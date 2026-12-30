//! The window and the page in it.
//! Everything about the window and WebView2 happens on the main thread. Slow work goes to other threads and comes back with `later`.
use crate::{
    clip::{Clip, Send_},
    files::{self, Files, Res},
    http,
};
use serde_json::{json, Value};
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    ffi::c_void,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicIsize, Ordering},
        mpsc, Arc, Mutex, OnceLock,
    },
    time::Duration,
};
use webview2_com::{take_pwstr, Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, Interface, BOOL, GUID, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::*,
        Graphics::{Dwm::*, Gdi::*},
        Security::SECURITY_ATTRIBUTES,
        System::{Com::*, DataExchange::COPYDATASTRUCT, LibraryLoader::GetModuleHandleW, Ole::OleInitialize, Registry::*, Threading::*},
        UI::{
            HiDpi::*,
            Input::KeyboardAndMouse::SetFocus,
            Shell::{Common::COMDLG_FILTERSPEC, *},
            WindowsAndMessaging::*,
        },
    },
};

const VERSION: &str = env!("EA_VERSION");
const REPO: &str = "https://github.com/JuneJune3/editapp";
const AUTH: [&str; 2] = ["https://dkvcuzqrjramglugridj.supabase.co/auth/v1/authorize?", "https://accounts.google.com/o/oauth2/v2/auth?"];
const HOME: &str = "app://editapp/";
const WM_LATER: u32 = WM_APP + 1;
const BACK: COLORREF = COLORREF(0x201c1a); // the color of the app's top bar, as 0xBBGGRR

type Job = Box<dyn FnOnce() + Send>;
struct App {
    files: Files,
    clip: Clip,
    root: PathBuf,
    data: PathBuf,
    test: bool,
    disk: Mutex<mpsc::Sender<Job>>,
    settings: Mutex<mpsc::Sender<Job>>,
}
static APP: OnceLock<App> = OnceLock::new();
static HWND_: AtomicIsize = AtomicIsize::new(0);
fn app() -> &'static App {
    APP.get().unwrap()
}
fn hwnd() -> HWND {
    HWND(HWND_.load(Ordering::Relaxed) as *mut c_void)
}

#[derive(Default)]
struct Ui {
    env: Option<ICoreWebView2Environment>,
    ctl: Option<ICoreWebView2Controller>,
    web: Option<ICoreWebView2>,
    asks: HashMap<u64, (ICoreWebView2WebResourceRequestedEventArgs, ICoreWebView2Deferral)>,
    next: u64,
    open: Option<String>,
    auth: Option<String>,
}
thread_local! {
    static UI: RefCell<Ui> = RefCell::default();
    static CLOSING: Cell<bool> = const { Cell::new(false) };
    static STUCK: Cell<bool> = const { Cell::new(false) };
    static FULL: Cell<Option<WINDOWPLACEMENT>> = const { Cell::new(None) };
}
fn ui<T>(f: impl FnOnce(&mut Ui) -> T) -> T {
    UI.with(|u| f(&mut u.borrow_mut()))
}

/** Run something on the main thread, once it's free. */
fn later(f: impl FnOnce() + Send + 'static) {
    let b: Box<Job> = Box::new(Box::new(f));
    let p = Box::into_raw(b);
    unsafe {
        if PostMessageW(Some(hwnd()), WM_LATER, WPARAM(0), LPARAM(p as isize)).is_err() {
            drop(Box::from_raw(p))
        }
    }
}
/** A line of threads that take jobs in order. One thread keeps the order; more are faster. */
fn workers(n: usize) -> Mutex<mpsc::Sender<Job>> {
    let (tx, rx) = mpsc::channel::<Job>();
    let rx = Arc::new(Mutex::new(rx));
    for _ in 0..n {
        let rx = rx.clone();
        std::thread::spawn(move || loop {
            let j = { rx.lock().unwrap().recv() };
            match j {
                Ok(j) => j(),
                Err(_) => break,
            }
        });
    }
    Mutex::new(tx)
}
fn tell(k: &str, v: Value) {
    let Some(w) = ui(|u| u.web.clone()) else { return };
    let s = HSTRING::from(json!({"k": k, "v": v}).to_string());
    unsafe {
        let _ = w.PostWebMessageAsJson(&s);
    }
}

// ---- what the page asks for ----
enum Out {
    Json(Value),
    Bytes(Vec<u8>),
}
type Reply = Res<Out>;
fn js(v: impl Into<Value>) -> Reply {
    Ok(Out::Json(v.into()))
}
struct Answer {
    status: i32,
    head: String,
    body: Vec<u8>,
}
impl From<Reply> for Answer {
    fn from(r: Reply) -> Self {
        match r {
            Ok(Out::Json(v)) => Answer { status: 200, head: "Content-Type: application/json".into(), body: v.to_string().into_bytes() },
            Ok(Out::Bytes(b)) => Answer { status: 200, head: "Content-Type: application/octet-stream".into(), body: b },
            Err(e) => Answer { status: 500, head: "Content-Type: text/plain; charset=utf-8".into(), body: e.into_bytes() },
        }
    }
}
fn answer(id: u64, a: Answer) {
    let Some(((args, wait), env)) = ui(|u| Some((u.asks.remove(&id)?, u.env.clone()?))) else { return };
    unsafe {
        let s = SHCreateMemStream(Some(&a.body));
        if let Ok(r) = env.CreateWebResourceResponse(
            s.as_ref(),
            a.status,
            if a.status < 400 { w!("OK") } else { w!("Error") },
            &HSTRING::from(a.head + "\r\nCache-Control: no-store"),
        ) {
            let _ = args.SetResponse(&r);
        }
        let _ = wait.Complete();
    }
}
fn page(path: &str, range: Option<String>) -> Answer {
    let miss = || Answer { status: 404, head: String::new(), body: vec![] };
    let Some(mut f) = files::page_file(&app().root, path) else { return miss() };
    if f == app().root {
        f.push("index.html")
    }
    let Ok(b) = fs::read(&f) else { return miss() };
    let (n, head) =
        (b.len() as u64, format!("Content-Type: {}\r\nX-Content-Type-Options: nosniff\r\nAccept-Ranges: bytes", files::mime(&f)));
    match range.and_then(|r| files::range(&r, n)) {
        Some((s, e)) => Answer {
            status: 206,
            head: format!("{head}\r\nContent-Range: bytes {s}-{}/{n}", e - 1),
            body: b[s as usize..e as usize].to_vec(),
        },
        None => Answer { status: 200, head, body: b },
    }
}
fn ask(id: u64, post: bool, uri: String, range: Option<String>, body: Vec<u8>) {
    let rest = uri.strip_prefix(HOME).unwrap_or("").split('#').next().unwrap_or("");
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    let (path, query) = (path.to_string(), query.to_string());
    let back = move |r: Reply| later(move || answer(id, r.into()));
    let on = |q: &Mutex<mpsc::Sender<Job>>, j: Job| {
        let _ = q.lock().unwrap().send(j);
    };
    let Some(name) = path.strip_prefix("_ea/").map(String::from) else {
        return on(
            &app().disk,
            Box::new(move || {
                let a = page(&path, range);
                later(move || answer(id, a))
            }),
        );
    };
    if !post {
        return answer(id, Answer { status: 405, head: String::new(), body: vec![] });
    }
    STUCK.set(false);
    let q = move |k: &str| {
        query.split('&').find_map(|p| p.split_once('=').filter(|x| x.0 == k)).map(|x| files::percent(x.1)).unwrap_or_default()
    };
    if name == "write" {
        return on(
            &app().disk,
            Box::new(move || {
                back(match (q("id").parse(), q("pos").parse()) {
                    (Ok(i), Ok(p)) => app().files.write(i, &body, p).map(|_| Out::Json(Value::Null)),
                    _ => Err("bad request".into()),
                })
            }),
        );
    }
    if name == "saveFile" {
        return later(move || back(save_file(&q("name"), &q("kind"), &body)));
    }
    let a: Vec<Value> = serde_json::from_slice(&body).unwrap_or_default();
    let s = |i: usize| a.get(i).and_then(Value::as_str).unwrap_or("").to_string();
    let n = |i: usize| a.get(i).and_then(Value::as_f64).unwrap_or(0.);
    let f = &app().files;
    match name.as_str() {
        "read" => {
            let (p, x, y) = (s(0), n(1) as u64, n(2) as u64);
            on(&app().disk, Box::new(move || back(f.read(&p, x, y).map(Out::Bytes))))
        }
        "size" => {
            let p = s(0);
            on(&app().disk, Box::new(move || back(f.size(&p).map(|n| Out::Json(n.into())))))
        }
        "close" => {
            let (i, ok) = (n(0) as u64, a.get(1).and_then(Value::as_bool).unwrap_or(false));
            on(&app().disk, Box::new(move || back(f.close(i, ok).map(|_| Out::Json(Value::Null)))))
        }
        // settings are written one after another, in the order the page sent them
        "getData" => {
            let k = s(0);
            on(&app().settings, Box::new(move || back(f.get_data(&k).map(|v| Out::Json(v.into())))))
        }
        "setData" => {
            let (k, v) = (s(0), a.get(1).and_then(Value::as_str).map(String::from));
            on(&app().settings, Box::new(move || back(f.set_data(&k, v.as_deref()).map(|_| Out::Json(Value::Null)))))
        }
        "update" => {
            let beta = a.first() == Some(&Value::Bool(true));
            std::thread::spawn(move || back(js(update(beta))));
        }
        "clipReady" => back(js(app().clip.ready())),
        "clipSetup" => {
            std::thread::spawn(move || back(app().clip.setup(&progress()).map(|_| Out::Json(Value::Null))));
        }
        "clipFetch" => {
            let (u, h, r) =
                (s(0), n(2), a.get(1).and_then(Value::as_array).and_then(|r| Some((r.first()?.as_f64()?, r.get(1)?.as_f64()?))));
            std::thread::spawn(move || {
                back(app().clip.get(&u, r, h, &progress()).map(|p| {
                    app().files.allow(&p);
                    Out::Json(p.into())
                }))
            });
        }
        "clipCancel" => {
            std::thread::spawn(move || {
                app().clip.cancel();
                back(js(Value::Null))
            });
        }
        // the rest opens windows, so it runs from the main loop and not from inside WebView2's own call
        _ => later(move || back(main_ask(&name, &a))),
    }
}
fn progress() -> Send_ {
    Arc::new(|m| later(move || tell("clip", m)))
}
fn update(beta: bool) -> Option<String> {
    let t =
        http::text(&format!("https://api.github.com/repos/JuneJune3/editapp/releases{}", if beta { "?per_page=15" } else { "/latest" }))
            .ok()?;
    let v = files::latest(&serde_json::from_str(&t).ok()?, beta)?;
    files::newer(&v, VERSION).then_some(v)
}

const KINDS: [(&str, &str, &str); 3] = [("png", "Picture", "png"), ("jpg", "Picture", "jpg"), ("preset", "EditApp preset", "eapreset")];
fn main_ask(name: &str, a: &[Value]) -> Reply {
    let s = |i: usize| a.get(i).and_then(Value::as_str).unwrap_or("");
    let f = &app().files;
    let media = files::MEDIA.join(";*.");
    let media = format!("*.{media}");
    match name {
        "pickMedia" => {
            let l: Vec<String> = pick("", "Videos, pictures and audio", &media, true)?.into_iter().filter(|p| files::is_media(p)).collect();
            l.iter().for_each(|p| f.allow(p));
            js(l)
        }
        "relink" => {
            let p = pick(&format!("Find {}", s(0)), "Media", &media, false)?.pop();
            if let Some(p) = &p {
                f.allow(p)
            }
            js(p)
        }
        "openProject" => {
            let p = match f.knows_project(s(0)) {
                Some(p) => p,
                None => match pick("", "EditApp project", "*.editapp", false)?.pop() {
                    Some(p) => p.into(),
                    None => return js(Value::Null),
                },
            };
            let (p, t) = f.open_project(&p)?;
            js(json!({"path": files::text(&p), "text": t}))
        }
        "saveProject" => {
            let p = match f.knows_project(s(1)) {
                Some(p) => p,
                None => match save(&FOLDERID_Documents, s(2), "EditApp project", "editapp")? {
                    Some(p) => p,
                    None => return js(Value::Null),
                },
            };
            files::atomic(&p, s(0).as_bytes())?;
            js(files::text(&f.add_project(&p)))
        }
        "openText" => {
            let Some(k) = KINDS.iter().find(|k| k.0 == s(0)) else { return js(Value::Null) };
            let Some(p) = pick("", k.1, &format!("*.{}", k.2), false)?.pop() else { return js(Value::Null) };
            if fs::metadata(&p).map_or(0, |m| m.len()) > 8 << 20 {
                return Err("That file is too big to be a preset.".into());
            }
            js(fs::read_to_string(p).map_err(|e| e.to_string())?)
        }
        "writer" => {
            let (dir, label, end) = out_kind(s(0));
            let Some(p) = save(dir, s(0), label, end)? else { return js(Value::Null) };
            let t = files::text(&p);
            js(json!({"id": f.writer(p)?, "path": t}))
        }
        "reveal" => {
            if f.was_made(s(0)) {
                reveal(s(0))
            }
            js(Value::Null)
        }
        "clipShow" => {
            shell_open(&files::text(app().clip.out()));
            js(Value::Null)
        }
        "link" => {
            match s(0) {
                "repo" => shell_open(REPO),
                "releases" => shell_open(&if !s(1).is_empty() && s(1).chars().all(|c| c.is_ascii_digit() || c == '.') {
                    format!("{REPO}/releases/tag/v{}", s(1))
                } else {
                    format!("{REPO}/releases/latest")
                }),
                "youtube" => shell_open("https://www.youtube.com/upload"),
                "tiktok" => shell_open("https://www.tiktok.com/tiktokstudio/upload"),
                "instagram" => shell_open("https://www.instagram.com/"),
                _ => {}
            }
            js(Value::Null)
        }
        // Sign-in opens in the real browser, so the person sees the address they are typing into.
        "signin" => {
            if AUTH.iter().any(|x| s(0).starts_with(x)) && s(0).is_ascii() && !s(0).contains(['"', ' ']) {
                shell_open(s(0))
            }
            js(Value::Null)
        }
        "win" => {
            unsafe {
                match s(0) {
                    "min" => {
                        let _ = ShowWindow(hwnd(), SW_MINIMIZE);
                    }
                    "max" => {
                        let _ = ShowWindow(hwnd(), if IsZoomed(hwnd()).as_bool() { SW_RESTORE } else { SW_MAXIMIZE });
                    }
                    "close" => {
                        let _ = PostMessageW(Some(hwnd()), WM_CLOSE, WPARAM(0), LPARAM(0));
                    }
                    "full" => full(FULL.get().is_none()),
                    _ => {}
                }
            }
            js(Value::Null)
        }
        "reallyClose" => {
            CLOSING.set(true);
            unsafe {
                let _ = PostMessageW(Some(hwnd()), WM_CLOSE, WPARAM(0), LPARAM(0));
            }
            js(Value::Null)
        }
        "ready" => {
            let (o, u) = ui(|u| (u.open.take(), u.auth.take()));
            if let Some(p) = o {
                tell("open", p.into())
            }
            if let Some(a) = u {
                tell("auth", a.into())
            }
            js(Value::Null)
        }
        _ => Err("blocked".into()),
    }
}
/// Where a finished file goes, from its ending: only the kinds EditApp makes.
fn out_kind(name: &str) -> (&'static GUID, &'static str, &'static str) {
    match name.rsplit('.').next().unwrap_or("") {
        "gif" => (&FOLDERID_Pictures, "GIF picture", "gif"),
        "zip" => (&FOLDERID_Pictures, "ZIP package", "zip"),
        "editpack" => (&FOLDERID_Documents, "EditApp project with its clips", "editpack"),
        "mp3" => (&FOLDERID_Music, "MP3 sound", "mp3"),
        "m4a" => (&FOLDERID_Music, "M4A sound", "m4a"),
        "wav" => (&FOLDERID_Music, "WAV sound", "wav"),
        "ogg" => (&FOLDERID_Music, "OGG sound", "ogg"),
        "editsong" => (&FOLDERID_Documents, "EditApp song", "editsong"),
        "xml" => (&FOLDERID_Documents, "Scene XML", "xml"),
        _ => (&FOLDERID_Videos, "MP4 video", "mp4"),
    }
}
fn save_file(name: &str, kind: &str, data: &[u8]) -> Reply {
    let Some(k) = KINDS.iter().find(|k| k.0 == kind) else { return js(Value::Null) };
    let Some(p) = save(if kind == "preset" { &FOLDERID_Documents } else { &FOLDERID_Pictures }, name, k.1, k.2)? else {
        return js(Value::Null);
    };
    files::atomic(&p, data)?;
    js(files::text(&p))
}

// ---- Windows' own dialogs, folders and browser ----
fn folder(id: &GUID) -> PathBuf {
    unsafe { SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).map(|p| PathBuf::from(take_pwstr(p))).unwrap_or_default() }
}
/** The automated test answers dialogs from a file. Only when it was started as a test. */
fn canned(k: &str) -> Option<Value> {
    if !app().test {
        return None;
    }
    let v: Value = serde_json::from_str(&fs::read_to_string(app().data.join("test-dialog.json")).ok()?).ok()?;
    Some(v[k].clone())
}
fn no(e: windows::core::Error) -> String {
    e.message()
}
fn shown(d: &IFileDialog) -> Res<bool> {
    match unsafe { d.Show(Some(hwnd())) } {
        Ok(_) => Ok(true),
        Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => Ok(false),
        Err(e) => Err(no(e)),
    }
}
fn path_of(i: &IShellItem) -> Res<String> {
    unsafe { i.GetDisplayName(SIGDN_FILESYSPATH).map(take_pwstr).map_err(no) }
}
fn pick(title: &str, label: &str, spec: &str, many: bool) -> Res<Vec<String>> {
    if let Some(v) = canned("open") {
        return Ok(serde_json::from_value(v).unwrap_or_default());
    }
    unsafe {
        let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).map_err(no)?;
        let (l, s) = (HSTRING::from(label), HSTRING::from(spec));
        let mut o = d.GetOptions().map_err(no)? | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST;
        if many {
            o |= FOS_ALLOWMULTISELECT
        }
        d.SetOptions(o).map_err(no)?;
        d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(l.as_ptr()), pszSpec: PCWSTR(s.as_ptr()) }]).map_err(no)?;
        if !title.is_empty() {
            let _ = d.SetTitle(&HSTRING::from(title));
        }
        if !shown(&d)? {
            return Ok(vec![]);
        }
        let r = d.GetResults().map_err(no)?;
        let n = r.GetCount().map_err(no)?;
        Ok((0..n).filter_map(|i| r.GetItemAt(i).ok().and_then(|i| path_of(&i).ok())).collect())
    }
}
fn save(dir: &GUID, name: &str, label: &str, end: &str) -> Res<Option<PathBuf>> {
    let mut p = if let Some(v) = canned("save") {
        match v.as_str() {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => return Ok(None),
        }
    } else {
        unsafe {
            let d: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER).map_err(no)?;
            let (l, s, e) = (HSTRING::from(label), HSTRING::from(format!("*.{end}")), HSTRING::from(end));
            let _ = d.SetOptions(d.GetOptions().map_err(no)? | FOS_FORCEFILESYSTEM | FOS_OVERWRITEPROMPT);
            d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(l.as_ptr()), pszSpec: PCWSTR(s.as_ptr()) }]).map_err(no)?;
            let _ = d.SetDefaultExtension(&e);
            let _ = d.SetFileName(&HSTRING::from(name));
            if let Ok(f) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(folder(dir).as_os_str()), None) {
                let _ = d.SetDefaultFolder(&f);
            }
            if !shown(&d)? {
                return Ok(None);
            }
            path_of(&d.GetResult().map_err(no)?)?
        }
    };
    if !p.to_lowercase().ends_with(&format!(".{end}")) {
        p += ".";
        p += end
    }
    Ok(Some(p.into()))
}
fn shell_open(u: &str) {
    if app().test {
        use std::io::Write;
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(app().data.join("test-opened.txt")) {
            let _ = writeln!(f, "{u}");
        }
        return;
    }
    unsafe {
        ShellExecuteW(Some(hwnd()), w!("open"), &HSTRING::from(u), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
    }
}
fn reveal(p: &str) {
    unsafe {
        let l = ILCreateFromPathW(&HSTRING::from(p));
        if !l.is_null() {
            let _ = SHOpenFolderAndSelectItems(l, None, 0);
            ILFree(Some(l));
        }
    }
}

// ---- the window ----
fn scale(px: i32) -> i32 {
    px * unsafe { GetDpiForWindow(hwnd()) }.max(96) as i32 / 96
}
/** The page fills the window, except a thin line on top that's there to resize by. */
fn grip() -> i32 {
    if FULL.get().is_some() || unsafe { IsZoomed(hwnd()) }.as_bool() {
        0
    } else {
        scale(4)
    }
}
fn fit() {
    let Some(c) = ui(|u| u.ctl.clone()) else { return };
    unsafe {
        let mut r = RECT::default();
        let _ = GetClientRect(hwnd(), &mut r);
        if r.right > 0 && r.bottom > 0 {
            r.top = grip();
            let _ = c.SetBounds(r);
        }
    }
}
fn full(on: bool) {
    unsafe {
        let h = hwnd();
        if on == FULL.get().is_some() {
            return;
        }
        if on {
            let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
            let mut m = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            let _ = GetWindowPlacement(h, &mut p);
            let _ = GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut m);
            FULL.set(Some(p));
            SetWindowLongPtrW(h, GWL_STYLE, (WS_POPUP | WS_VISIBLE).0 as isize);
            let r = m.rcMonitor;
            let _ = SetWindowPos(h, Some(HWND_TOP), r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_FRAMECHANGED);
        } else if let Some(p) = FULL.take() {
            SetWindowLongPtrW(h, GWL_STYLE, (WS_OVERLAPPEDWINDOW | WS_VISIBLE).0 as isize);
            let _ = SetWindowPlacement(h, &p);
            let _ = SetWindowPos(h, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        }
        fit()
    }
}
fn show() {
    unsafe {
        if !IsWindowVisible(hwnd()).as_bool() {
            let _ = ShowWindow(hwnd(), if app().test { SW_SHOW } else { SW_SHOWMAXIMIZED });
            let _ = SetForegroundWindow(hwnd());
            fit()
        }
    }
}
fn front() {
    unsafe {
        if IsIconic(hwnd()).as_bool() {
            let _ = ShowWindow(hwnd(), SW_RESTORE);
        }
        let _ = SetForegroundWindow(hwnd());
    }
}
/** A project file or an editapp:// link, from the command line or a second start. */
fn given(a: &str, first: bool) {
    let (k, v) = if a.get(..10).is_some_and(|p| p.eq_ignore_ascii_case("editapp://")) {
        ("auth", a.to_string())
    } else if a.to_lowercase().ends_with(".editapp") && Path::new(a).is_file() {
        ("open", files::text(&app().files.add_project(Path::new(a))))
    } else {
        return;
    };
    if first {
        ui(|u| if k == "auth" { u.auth = Some(v) } else { u.open = Some(v) })
    } else {
        tell(k, v.into())
    }
}
extern "system" fn proc(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        match m {
            WM_LATER => {
                let f = Box::from_raw(lp.0 as *mut Job);
                f();
                return LRESULT(0);
            }
            WM_NCCALCSIZE if wp.0 != 0 => {
                if FULL.get().is_some() {
                    return LRESULT(0);
                }
                let p = &mut *(lp.0 as *mut NCCALCSIZE_PARAMS);
                let top = p.rgrc[0].top;
                let r = DefWindowProcW(h, m, wp, lp);
                if r.0 != 0 {
                    return r;
                }
                p.rgrc[0].top = top
                    + if IsZoomed(h).as_bool() {
                        let d = GetDpiForWindow(h);
                        GetSystemMetricsForDpi(SM_CYSIZEFRAME, d) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, d)
                    } else {
                        0
                    };
                return LRESULT(0);
            }
            WM_NCHITTEST => {
                let r = DefWindowProcW(h, m, wp, lp);
                if r.0 == HTCLIENT as isize && grip() > 0 {
                    let mut b = RECT::default();
                    let _ = GetWindowRect(h, &mut b);
                    if ((lp.0 >> 16) as i16 as i32) < b.top + grip() + 1 {
                        return LRESULT(HTTOP as isize);
                    }
                }
                return r;
            }
            WM_GETMINMAXINFO => {
                let i = &mut *(lp.0 as *mut MINMAXINFO);
                let d = GetDpiForWindow(h).max(96) as i32;
                i.ptMinTrackSize = POINT { x: 1080 * d / 96, y: 640 * d / 96 };
                return LRESULT(0);
            }
            WM_SIZE => {
                if wp.0 != SIZE_MINIMIZED as usize {
                    fit()
                }
                return LRESULT(0);
            }
            WM_MOVE => {
                if let Some(c) = ui(|u| u.ctl.clone()) {
                    let _ = c.NotifyParentWindowPositionChanged();
                }
            }
            WM_DPICHANGED => {
                let r = &*(lp.0 as *const RECT);
                let _ = SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
                return LRESULT(0);
            }
            WM_SETFOCUS => {
                if let Some(c) = ui(|u| u.ctl.clone()) {
                    let _ = c.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                }
                return LRESULT(0);
            }
            WM_TIMER => {
                let _ = KillTimer(Some(h), 1);
                show();
                return LRESULT(0);
            }
            WM_COPYDATA => {
                let c = &*(lp.0 as *const COPYDATASTRUCT);
                if c.dwData == 0xEA && !c.lpData.is_null() && c.cbData < 1 << 16 {
                    let s = String::from_utf8_lossy(std::slice::from_raw_parts(c.lpData as *const u8, c.cbData as usize)).into_owned();
                    later(move || {
                        front();
                        for a in s.split('\0') {
                            given(a, false)
                        }
                    })
                }
                return LRESULT(1);
            }
            // the page is asked first, so nothing unsaved is lost; a page that can't answer doesn't keep the window open
            WM_CLOSE => {
                if CLOSING.get() || STUCK.get() || ui(|u| u.web.is_none()) {
                    let _ = DestroyWindow(h);
                } else {
                    tell("ask-close", Value::Null)
                }
                return LRESULT(0);
            }
            WM_QUERYENDSESSION => {
                tell("ask-close", Value::Null);
                return LRESULT(1);
            }
            WM_DESTROY => {
                if let Some(c) = ui(|u| {
                    u.web = None;
                    u.asks.clear();
                    u.ctl.take()
                }) {
                    let _ = c.Close();
                }
                app().clip.cancel();
                PostQuitMessage(0);
                return LRESULT(0);
            }
            _ => {}
        }
        DefWindowProcW(h, m, wp, lp)
    }
}

// ---- the page's engine ----
unsafe fn read_all(s: &IStream) -> Vec<u8> {
    let mut o = vec![];
    let mut b = vec![0u8; 1 << 18];
    loop {
        let mut n = 0;
        if s.Read(b.as_mut_ptr().cast(), b.len() as u32, Some(&mut n)).is_err() || n == 0 {
            return o;
        }
        o.extend_from_slice(&b[..n as usize])
    }
}
unsafe fn string(f: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut p = PWSTR::null();
    if f(&mut p).is_ok() {
        take_pwstr(p)
    } else {
        String::new()
    }
}
fn start_page() {
    let o = CoreWebView2EnvironmentOptions::default();
    let scheme = CoreWebView2CustomSchemeRegistration::new("app".into());
    unsafe {
        scheme.set_treat_as_secure(true);
        scheme.set_has_authority_component(true);
        o.set_scheme_registrations(vec![Some(scheme.into())]);
        // an export goes on at full speed while the window is covered; sound may start by itself, as in any editor
        let more = if app().test { std::env::var("EDITAPP_ARGS").unwrap_or_default() } else { String::new() };
        o.set_additional_browser_arguments(format!("--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required --ignore-gpu-blocklist {more}"));
        let h = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(|r, env| {
            step(&format!("engine {r:?}"));
            r?;
            let Some(env) = env else { return Ok(()) };
            ui(|u| u.env = Some(env.clone()));
            env.CreateCoreWebView2Controller(
                hwnd(),
                &CreateCoreWebView2ControllerCompletedHandler::create(Box::new(|r, c| {
                    step(&format!("view {r:?}"));
                    if r.is_err() {
                        broken()
                    }
                    r?;
                    let Some(c) = c else { return Ok(()) };
                    let e = set_up(&c);
                    step(&format!("set up {e:?}"));
                    if e.is_err() {
                        broken()
                    }
                    e
                })),
            )
        }));
        let o: ICoreWebView2EnvironmentOptions = o.into();
        if CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &HSTRING::from(app().data.join("web").as_os_str()), &o, &h).is_err() {
            broken()
        }
    }
}
unsafe fn set_up(c: &ICoreWebView2Controller) -> windows::core::Result<()> {
    let w = c.CoreWebView2()?;
    let mut t = 0i64;
    let s = w.Settings()?;
    s.SetAreDefaultContextMenusEnabled(false)?;
    s.SetIsStatusBarEnabled(false)?;
    s.SetIsZoomControlEnabled(false)?;
    s.SetAreDevToolsEnabled(app().test)?;
    s.SetAreHostObjectsAllowed(false)?;
    s.SetAreDefaultScriptDialogsEnabled(true)?;
    if let Ok(s) = s.cast::<ICoreWebView2Settings3>() {
        s.SetAreBrowserAcceleratorKeysEnabled(false)?
    } // Ctrl+P, F5 and the like belong to the app
    if let Ok(s) = s.cast::<ICoreWebView2Settings4>() {
        s.SetIsPasswordAutosaveEnabled(false)?;
        s.SetIsGeneralAutofillEnabled(false)?
    }
    if let Ok(s) = s.cast::<ICoreWebView2Settings5>() {
        s.SetIsPinchZoomEnabled(false)?
    }
    if let Ok(s) = s.cast::<ICoreWebView2Settings6>() {
        s.SetIsSwipeNavigationEnabled(false)?
    }
    if let Ok(s) = s.cast::<ICoreWebView2Settings9>() {
        s.SetIsNonClientRegionSupportEnabled(true)?
    } // drag the window by the top bar
    if let Ok(c) = c.cast::<ICoreWebView2Controller2>() {
        c.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 255, R: 0x12, G: 0x13, B: 0x16 })?
    }

    if let Ok(w) = w.cast::<ICoreWebView2_22>() {
        w.AddWebResourceRequestedFilterWithRequestSourceKinds(
            w!("app://*"),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        )?
    } else {
        #[allow(deprecated)]
        w.AddWebResourceRequestedFilter(w!("app://*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?
    }
    w.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(|_, a| {
            let Some(a) = a else { return Ok(()) };
            let r = a.Request()?;
            let uri = string(|p| r.Uri(p));
            let post = string(|p| r.Method(p)) == "POST";
            let body = if post { r.Content().map(|s| read_all(&s)).unwrap_or_default() } else { vec![] };
            let range = r.Headers().ok().map(|h| string(|p| h.GetHeader(w!("Range"), p))).filter(|s| !s.is_empty());
            let d = a.GetDeferral()?;
            let id = ui(|u| {
                u.next += 1;
                u.asks.insert(u.next, (a, d));
                u.next
            });
            ask(id, post, uri, range, body);
            Ok(())
        })),
        &mut t,
    )?;
    // picked and dropped files: Windows gives their real path
    w.add_WebMessageReceived(
        &WebMessageReceivedEventHandler::create(Box::new(|_, a| {
            let Some(a) = a else { return Ok(()) };
            if !string(|p| a.Source(p)).starts_with(HOME) {
                return Ok(());
            }
            let v: Value = serde_json::from_str(&string(|p| a.WebMessageAsJson(p))).unwrap_or_default();
            let mut path = String::new();
            if let Ok(l) = a.cast::<ICoreWebView2WebMessageReceivedEventArgs2>().and_then(|a| a.AdditionalObjects()) {
                if let Ok(f) = l.GetValueAtIndex(0).and_then(|o| o.cast::<ICoreWebView2File>()) {
                    path = string(|p| f.Path(p))
                }
            }
            app().files.allow(&path);
            if let Some(w) = ui(|u| u.web.clone()) {
                w.PostWebMessageAsJson(&HSTRING::from(json!({"k": "path", "id": v["id"], "v": path}).to_string()))?
            }
            Ok(())
        })),
        &mut t,
    )?;
    // the page may use the microphone (for calls) and show notifications; nothing else
    w.add_PermissionRequested(
        &PermissionRequestedEventHandler::create(Box::new(|_, a| {
            let Some(a) = a else { return Ok(()) };
            let mut k = COREWEBVIEW2_PERMISSION_KIND::default();
            a.PermissionKind(&mut k)?;
            let ok = string(|p| a.Uri(p)).starts_with(HOME)
                && [COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS].contains(&k);
            if let Ok(a) = a.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                let _ = a.SetSavesInProfile(false);
            }
            a.SetState(if ok { COREWEBVIEW2_PERMISSION_STATE_ALLOW } else { COREWEBVIEW2_PERMISSION_STATE_DENY })
        })),
        &mut t,
    )?;
    // links to our own pages open in the real browser; anything else goes nowhere
    w.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(|_, a| {
            let Some(a) = a else { return Ok(()) };
            a.SetHandled(true)?;
            let u = string(|p| a.Uri(p));
            let ours = |b: &str| u.strip_prefix(b).is_some_and(|r| r.is_empty() || r.starts_with('/'));
            if u.is_ascii() && (ours("https://editapp.pages.dev") || ours(REPO)) {
                later(move || shell_open(&u))
            }
            Ok(())
        })),
        &mut t,
    )?;
    w.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(|_, a| {
            if let Some(a) = a {
                if !string(|p| a.Uri(p)).starts_with(HOME) {
                    a.SetCancel(true)?
                }
            }
            Ok(())
        })),
        &mut t,
    )?;
    w.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(|_, a| {
            let mut ok = BOOL(0);
            if let Some(a) = a {
                a.IsSuccess(&mut ok)?
            }
            step(&format!("page {}", ok.as_bool()));
            show();
            Ok(())
        })),
        &mut t,
    )?;
    w.add_ContainsFullScreenElementChanged(
        &ContainsFullScreenElementChangedEventHandler::create(Box::new(|w, _| {
            if let Some(w) = w {
                let mut b = BOOL(0);
                w.ContainsFullScreenElement(&mut b)?;
                full(b.as_bool())
            }
            Ok(())
        })),
        &mut t,
    )?;
    w.add_ProcessFailed(
        &ProcessFailedEventHandler::create(Box::new(|w, a| {
            let (Some(w), Some(a)) = (w, a) else { return Ok(()) };
            let mut k = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            a.ProcessFailedKind(&mut k)?;
            match k {
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => STUCK.set(true),
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => w.Reload()?, // the autosaved copy is offered on the home screen
                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => {
                    if let Ok(e) = std::env::current_exe() {
                        let _ = std::process::Command::new(e)
                            .arg("--again")
                            .args(std::env::args_os().skip(1).filter(|a| a.to_string_lossy().starts_with("--user-data-dir")))
                            .spawn();
                    }
                    std::process::exit(1)
                }
                _ => {}
            }
            Ok(())
        })),
        &mut t,
    )?;
    let js = HSTRING::from(include_str!("bridge.js").replace("%VERSION%", VERSION));
    let (c, page) = (c.clone(), w.clone());
    w.AddScriptToExecuteOnDocumentCreated(
        &js,
        &AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |r, _| {
            r?;
            ui(|u| {
                u.ctl = Some(c.clone());
                u.web = Some(page.clone())
            });
            c.SetIsVisible(true)?;
            fit();
            page.Navigate(w!("app://editapp/index.html"))?;
            SetTimer(Some(hwnd()), 1, 4000, None);
            let _ = SetFocus(Some(hwnd()));
            Ok(())
        })),
    )
}
/** Steps of the start, for the automated test's log. */
fn step(s: &str) {
    if app().test {
        eprintln!("[app] {s}")
    }
}
fn broken() {
    say("EditApp couldn’t start Microsoft Edge WebView2, the part of Windows it uses to show its window. Restart the computer and try again. If that doesn’t help, install WebView2 again from Microsoft’s website.");
    std::process::exit(1)
}
fn say(s: &str) {
    if std::env::var_os("EDITAPP_TEST").is_some() {
        eprintln!("{s}");
        return;
    }
    unsafe {
        MessageBoxW(None, &HSTRING::from(s), w!("EditApp"), MB_OK | MB_ICONINFORMATION);
    }
}

// ---- starting ----
/** 0.3.0 and older came with their own copy of the browser engine. What the page kept there (sign-in, made sounds and cut-outs) moves over once. */
fn move_in(old: &Path, new: &Path) {
    if new.exists() {
        return;
    }
    let to = new.join("EBWebView").join("Default");
    fn copy(a: &Path, b: &Path) -> std::io::Result<()> {
        fs::create_dir_all(b)?;
        for e in fs::read_dir(a)? {
            let e = e?;
            let t = b.join(e.file_name());
            if e.file_type()?.is_dir() {
                copy(&e.path(), &t)?
            } else if e.file_name() != "LOCK" {
                fs::copy(e.path(), t)?;
            }
        }
        Ok(())
    }
    for d in ["IndexedDB", "Local Storage"] {
        let a = old.join(d);
        if a.is_dir() && copy(&a, &to.join(d)).is_err() {
            let _ = fs::remove_dir_all(to.join(d));
        }
    }
    for d in ["Cache", "Code Cache", "GPUCache", "DawnCache", "DawnGraphiteCache", "DawnWebGPUCache"] {
        let _ = fs::remove_dir_all(old.join(d));
    }
}
/** editapp:// links open this program. */
fn register() -> windows::core::Result<()> {
    let exe = std::env::current_exe().map_err(|_| E_FAIL)?;
    let cmd = format!("\"{}\" \"%1\"", exe.display());
    let put = |k: PCWSTR, n: PCWSTR, v: &str| unsafe {
        let v: Vec<u16> = v.encode_utf16().chain([0]).collect();
        RegSetKeyValueW(HKEY_CURRENT_USER, k, n, REG_SZ.0, Some(v.as_ptr().cast()), v.len() as u32 * 2).ok()
    };
    put(w!("Software\\Classes\\editapp"), PCWSTR::null(), "URL:editapp")?;
    put(w!("Software\\Classes\\editapp"), w!("URL Protocol"), "")?;
    put(w!("Software\\Classes\\editapp\\shell\\open\\command"), PCWSTR::null(), &cmd)
}
pub fn run() {
    let test = std::env::var_os("EDITAPP_TEST").is_some();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let given_: Vec<&String> = args.iter().filter(|a| !a.starts_with("--")).collect();
    let data = args
        .iter()
        .find_map(|a| a.strip_prefix("--user-data-dir="))
        .filter(|_| test)
        .map(PathBuf::from)
        .unwrap_or_else(|| folder(&FOLDERID_RoamingAppData).join("EditApp"));
    if args.iter().any(|a| a == "--again") {
        std::thread::sleep(Duration::from_millis(1500))
    }
    unsafe {
        // one window per person: a second start hands over what it was given
        let name = format!("EditApp {}", files::text(&data).to_lowercase().replace('\\', "/"));
        let title = HSTRING::from(&name);
        let _one = CreateMutexW(None::<*const SECURITY_ATTRIBUTES>, false, &HSTRING::from(format!("Local\\{name}")));
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let full: Vec<String> =
                given_.iter().map(|a| if a.contains("://") { a.to_string() } else { files::text(&files::key(a)) }).collect();
            let s = full.join("\0");
            for _ in 0..40 {
                let mut h = HWND::default();
                while let Ok(n) = FindWindowExW(Some(HWND_MESSAGE), Some(h).filter(|h| !h.is_invalid()), w!("EditAppDoor"), &title) {
                    h = n;
                    let mut p = 0;
                    GetWindowThreadProcessId(h, Some(&mut p));
                    let _ = AllowSetForegroundWindow(p);
                    let c = COPYDATASTRUCT { dwData: 0xEA, cbData: s.len() as u32, lpData: s.as_ptr() as *mut c_void };
                    SendMessageW(h, WM_COPYDATA, Some(WPARAM(0)), Some(LPARAM(&c as *const _ as isize)));
                    return;
                }
                std::thread::sleep(Duration::from_millis(100))
            }
            return;
        }
        let mut v = PWSTR::null();
        if GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut v).is_err() || v.is_null() {
            say("EditApp needs Microsoft Edge WebView2, a part of Windows that’s missing on this computer. Run the EditApp installer again to add it.");
            return;
        }
        CoTaskMemFree(Some(v.0 as _));
        let _ = OleInitialize(None);
        let _ = fs::create_dir_all(&data);
        let root = std::env::current_exe().ok().and_then(|e| Some(e.parent()?.join("app"))).unwrap_or_default();
        let videos = if test { data.join("videos") } else { folder(&FOLDERID_Videos) };
        move_in(&data, &data.join("web"));
        let _ = APP.set(App {
            files: Files::new(data.join("data")),
            clip: Clip::new(data.join("tools"), videos, test),
            root,
            data,
            test,
            disk: workers(4),
            settings: workers(1),
        });
        if !test {
            let _ = register();
        }
        let me: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
        let icon = LoadIconW(Some(me), PCWSTR(1 as *const u16)).unwrap_or_default();
        RegisterClassExW(&WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(proc),
            hInstance: me,
            hIcon: icon,
            hIconSm: icon,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hbrBackground: CreateSolidBrush(BACK),
            lpszClassName: w!("EditApp"),
            ..Default::default()
        });
        RegisterClassExW(&WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(door),
            hInstance: me,
            lpszClassName: w!("EditAppDoor"),
            ..Default::default()
        });
        let d = GetDpiForSystem() as i32;
        let (sw, sh) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
        let (wd, ht) = (1500 * d / 96, 920 * d / 96);
        let Ok(h) = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("EditApp"),
            w!("EditApp"),
            WS_OVERLAPPEDWINDOW,
            (sw - wd).max(0) / 2,
            (sh - ht).max(0) / 2,
            wd,
            ht,
            None,
            None,
            Some(me),
            None,
        ) else {
            return;
        };
        HWND_.store(h.0 as isize, Ordering::Relaxed);
        let _door = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("EditAppDoor"),
            &title,
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            Some(me),
            None,
        );
        let dark = BOOL(1);
        let _ = DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark as *const _ as _, 4);
        let _ = SetWindowPos(h, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        for a in &given_ {
            given(a, true)
        }
        start_page();
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&m);
            DispatchMessageW(&m);
        }
        std::process::exit(0)
    }
}
/** An unseen window that a second start can find by name. */
extern "system" fn door(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if m == WM_COPYDATA {
        return proc(h, m, wp, lp);
    }
    unsafe { DefWindowProcW(h, m, wp, lp) }
}
