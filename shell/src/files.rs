//! Files and settings. The page can only reach what the person chose: picked, dropped, or part of a project they opened.
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

pub type Res<T> = Result<T, String>;
pub const MEDIA: &[&str] = &[
    "mp4", "mov", "m4v", "mkv", "webm", "avi", "ts", "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "svg", "mp3", "wav", "m4a", "aac",
    "ogg", "opus", "flac", "glb", "gltf", "obj", "stl",
];

pub fn ext(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}
pub fn is_media(p: &str) -> bool {
    MEDIA.contains(&ext(Path::new(p)).as_str())
}
/** One spelling per file, without asking the disk. */
pub fn key(p: impl AsRef<Path>) -> PathBuf {
    let p = std::path::absolute(p.as_ref()).unwrap_or_else(|_| p.as_ref().into());
    let mut o = PathBuf::new();
    for c in p.components() {
        match c {
            std::path::Component::ParentDir => {
                o.pop();
            }
            std::path::Component::CurDir => {}
            c => o.push(c),
        }
    }
    o
}
pub fn text(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
fn oops(e: io::Error) -> String {
    match e.kind() {
        io::ErrorKind::NotFound => "That file can’t be found. It may have been moved or deleted.".into(),
        io::ErrorKind::PermissionDenied => "Windows doesn’t allow that. The file may be open in another program.".into(),
        io::ErrorKind::StorageFull => "The disk is full.".into(),
        _ => e.to_string(),
    }
}
/** Write next to the file, then swap, so a crash never leaves half a file. */
pub fn atomic(f: &Path, data: &[u8]) -> Res<()> {
    if let Some(d) = f.parent() {
        fs::create_dir_all(d).map_err(oops)?
    }
    let mut t = f.as_os_str().to_owned();
    t.push(format!(".{}.tmp", std::process::id()));
    let t = PathBuf::from(t);
    fs::write(&t, data).and_then(|_| fs::rename(&t, f)).map_err(|e| {
        let _ = fs::remove_file(&t);
        oops(e)
    })
}

#[cfg(windows)]
fn read_at(f: &File, b: &mut [u8], at: u64) -> io::Result<usize> {
    std::os::windows::fs::FileExt::seek_read(f, b, at)
}
#[cfg(unix)]
fn read_at(f: &File, b: &mut [u8], at: u64) -> io::Result<usize> {
    std::os::unix::fs::FileExt::read_at(f, b, at)
}
#[cfg(windows)]
fn write_at(f: &File, b: &[u8], at: u64) -> io::Result<usize> {
    std::os::windows::fs::FileExt::seek_write(f, b, at)
}
#[cfg(unix)]
fn write_at(f: &File, b: &[u8], at: u64) -> io::Result<usize> {
    std::os::unix::fs::FileExt::write_at(f, b, at)
}

struct Writer {
    f: Arc<File>,
    to: PathBuf,
}
#[derive(Default)]
struct Inner {
    media: HashSet<PathBuf>,
    projects: HashSet<PathBuf>,
    made: HashSet<PathBuf>,
    open: HashMap<PathBuf, Arc<File>>,
    order: VecDeque<PathBuf>,
    writers: HashMap<u64, Writer>,
    next: u64,
}
pub struct Files {
    data: PathBuf,
    m: Mutex<Inner>,
}

impl Files {
    pub fn new(data: PathBuf) -> Self {
        Self { data, m: Default::default() }
    }
    fn i(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.m.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn allow(&self, p: &str) {
        if is_media(p) && Path::new(p).is_absolute() {
            self.i().media.insert(key(p));
        }
    }
    pub fn allow_project(&self, p: &Value) {
        if let Some(a) = p["assets"].as_object() {
            for v in a.values() {
                if let Some(p) = v["path"].as_str() {
                    self.allow(p)
                }
            }
        }
    }
    pub fn add_project(&self, p: &Path) -> PathBuf {
        let k = key(p);
        self.i().projects.insert(k.clone());
        k
    }
    pub fn knows_project(&self, p: &str) -> Option<PathBuf> {
        let k = key(p);
        (ext(&k) == "editapp" && self.i().projects.contains(&k)).then_some(k)
    }
    pub fn is_media_open(&self, p: &Path) -> bool {
        self.i().media.contains(&key(p))
    }
    pub fn was_made(&self, p: &str) -> bool {
        self.i().made.contains(Path::new(p))
    }

    fn file(&self, p: &str) -> Res<Arc<File>> {
        let k = key(p);
        let mut i = self.i();
        if !i.media.contains(&k) {
            return Err("This file hasn’t been added to the project.".into());
        }
        if let Some(f) = i.open.get(&k) {
            return Ok(f.clone());
        }
        drop(i);
        let f = Arc::new(File::open(&k).map_err(oops)?);
        i = self.i();
        i.open.insert(k.clone(), f.clone());
        i.order.push_back(k);
        if i.order.len() > 24 {
            if let Some(o) = i.order.pop_front() {
                i.open.remove(&o);
            }
        }
        Ok(f)
    }
    pub fn size(&self, p: &str) -> Res<u64> {
        Ok(self.file(p)?.metadata().map_err(oops)?.len())
    }
    pub fn read(&self, p: &str, s: u64, e: u64) -> Res<Vec<u8>> {
        let f = self.file(p)?;
        let left = f.metadata().map_err(oops)?.len().saturating_sub(s);
        let mut b = vec![0; e.saturating_sub(s).min(left).min(256 << 20) as usize];
        let mut got = 0;
        while got < b.len() {
            match read_at(&f, &mut b[got..], s + got as u64) {
                Ok(0) => break,
                Ok(n) => got += n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) => return Err(oops(e)),
            }
        }
        b.truncate(got);
        Ok(b)
    }

    pub fn open_project(&self, p: &Path) -> Res<(PathBuf, String)> {
        let k = key(p);
        let t = fs::read_to_string(&k).map_err(|_| {
            format!("“{}” can’t be found. It may have been moved or deleted.", k.file_name().unwrap_or_default().to_string_lossy())
        })?;
        self.i().projects.insert(k.clone());
        if let Ok(v) = serde_json::from_str(&t) {
            self.allow_project(&v)
        } // the page reports damaged files
        Ok((k, t))
    }

    /** A video being written. It becomes the real file only when it's finished. */
    pub fn writer(&self, to: PathBuf) -> Res<u64> {
        if self.is_media_open(&to) {
            return Err("That file is used in this project. Pick a different name.".into());
        }
        let f = Arc::new(File::create(part(&to)).map_err(oops)?);
        let mut i = self.i();
        i.next += 1;
        let id = i.next;
        i.writers.insert(id, Writer { f, to });
        Ok(id)
    }
    pub fn write(&self, id: u64, data: &[u8], pos: u64) -> Res<()> {
        let f = self.i().writers.get(&id).map(|w| w.f.clone()).ok_or("closed")?;
        let mut o = 0;
        while o < data.len() {
            o += write_at(&f, &data[o..], pos + o as u64).map_err(oops)?
        }
        Ok(())
    }
    pub fn close(&self, id: u64, ok: bool) -> Res<()> {
        let Some(Writer { f, to }) = self.i().writers.remove(&id) else { return Ok(()) };
        drop(f);
        let p = part(&to);
        if !ok {
            let _ = fs::remove_file(p);
            return Ok(());
        }
        fs::rename(p, &to).map_err(oops)?;
        self.i().made.insert(to);
        Ok(())
    }

    fn data_file(&self, k: &str) -> Res<PathBuf> {
        let n = k.chars().count();
        if n == 0 || n > 120 || !k.chars().all(|c| c.is_alphanumeric() || " ._-".contains(c)) {
            return Err("bad key".into());
        }
        Ok(self
            .data
            .join(k.chars().map(|c| if c.is_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect::<String>() + ".json"))
    }
    pub fn get_data(&self, k: &str) -> Res<Option<String>> {
        let Ok(s) = fs::read_to_string(self.data_file(k)?) else { return Ok(None) };
        if k.starts_with("proj-") || ["recovery", "studies", "recent"].contains(&k) {
            let Ok(v) = serde_json::from_str::<Value>(&s) else { return Ok(None) };
            let each = |f: &dyn Fn(&str)| {
                for r in v.as_array().into_iter().flatten() {
                    if let Some(p) = r["path"].as_str() {
                        f(p)
                    }
                }
            };
            match k {
                "recovery" => {
                    self.allow_project(&v["project"]);
                    if let Some(p) = v["path"].as_str() {
                        self.add_project(Path::new(p));
                    }
                }
                "studies" => each(&|p| self.allow(p)),
                "recent" => each(&|p| {
                    self.add_project(Path::new(p));
                }),
                _ => self.allow_project(&v),
            }
        }
        Ok(Some(s))
    }
    pub fn set_data(&self, k: &str, v: Option<&str>) -> Res<()> {
        let f = self.data_file(k)?;
        match v {
            Some(s) => atomic(&f, s.as_bytes()),
            None => match fs::remove_file(f) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => Err(oops(e)),
                _ => Ok(()),
            },
        }
    }
}
fn part(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".part");
    s.into()
}

/** Is version a newer than b? */
pub fn newer(a: &str, b: &str) -> bool {
    let n = |s: &str| {
        let mut v: Vec<u32> = s.trim_start_matches('v').split('.').map(|x| x.parse().unwrap_or(0)).collect();
        v.resize(3, 0);
        v
    };
    n(a) > n(b)
}
/** The newest version in GitHub's answer: one release, or a list that also has betas in it. */
pub fn latest(v: &serde_json::Value, beta: bool) -> Option<String> {
    let one = |r: &Value| {
        (r["draft"] != true && (beta || r["prerelease"] != true))
            .then(|| r["tag_name"].as_str().map(|t| t.trim_start_matches('v').to_string()))
            .flatten()
    };
    match v.as_array() {
        Some(l) => {
            l.iter().filter_map(one).fold(None, |m: Option<String>, x| if m.as_deref().is_none_or(|m| newer(&x, m)) { Some(x) } else { m })
        }
        None => one(v),
    }
}
pub fn percent(s: &str) -> String {
    let b = s.as_bytes();
    let (mut o, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        if b[i] == b'%' {
            if let Some(h) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                o.push(h);
                i += 3;
                continue;
            }
        }
        o.push(b[i]);
        i += 1
    }
    String::from_utf8_lossy(&o).into_owned()
}
/** The app's own page files, and nothing outside their folder. */
pub fn page_file(root: &Path, url_path: &str) -> Option<PathBuf> {
    let p = percent(url_path);
    let mut o = root.to_path_buf();
    for s in p.split('/').filter(|s| !s.is_empty()) {
        if s == ".." || s == "." || s.contains(['\\', ':', '\0']) {
            return None;
        }
        o.push(s)
    }
    Some(o)
}
pub fn mime(p: &Path) -> &'static str {
    match ext(p).as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "webmanifest" => "application/json",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "mp4" => "video/mp4",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}
/** "bytes=5-9", "bytes=5-" and "bytes=-4" for a file of n bytes: first and one past the last. */
pub fn range(h: &str, n: u64) -> Option<(u64, u64)> {
    let (a, b) = h.trim().strip_prefix("bytes=")?.split_once('-')?;
    let (s, e) = match (a.parse::<u64>(), b.parse::<u64>()) {
        (Ok(s), Ok(e)) => (s, e.saturating_add(1).min(n)),
        (Ok(s), _) => (s, n),
        (_, Ok(l)) => (n.saturating_sub(l), n),
        _ => return None,
    };
    (s < e).then_some((s, e))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ea-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    #[test]
    fn only_chosen_files_open() {
        let d = tmp("a");
        let f = d.join("a.mp4");
        fs::write(&f, b"0123456789").unwrap();
        let s = Files::new(d.join("data"));
        let p = text(&f);
        assert!(s.read(&p, 0, 4).is_err());
        s.allow(&p);
        assert_eq!(s.read(&p, 2, 5).unwrap(), b"234");
        assert_eq!(s.read(&p, 8, 99).unwrap(), b"89");
        assert_eq!(s.read(&p, 50, 99).unwrap(), b"");
        assert_eq!(s.size(&p).unwrap(), 10);
        assert!(s.read(&text(&d.join("x/../a.mp4")), 0, 1).is_ok());
        let t = d.join("secret.txt");
        fs::write(&t, b"x").unwrap();
        s.allow(&text(&t));
        assert!(s.read(&text(&t), 0, 1).is_err());
        s.allow("a.mp4");
        assert!(s.read("a.mp4", 0, 1).is_err());
    }
    #[test]
    fn projects_bring_their_clips() {
        let d = tmp("b");
        let c = d.join("c.mov");
        fs::write(&c, b"abc").unwrap();
        let p = d.join("p.editapp");
        fs::write(&p, serde_json::json!({"assets": {"1": {"path": text(&c)}}}).to_string()).unwrap();
        let s = Files::new(d.join("data"));
        assert!(s.knows_project(&text(&p)).is_none());
        s.open_project(&p).unwrap();
        assert!(s.knows_project(&text(&p)).is_some());
        assert_eq!(s.size(&text(&c)).unwrap(), 3);
        assert!(s.open_project(&d.join("no.editapp")).unwrap_err().contains("no.editapp"));
    }
    #[test]
    fn settings_stay_in_their_folder() {
        let d = tmp("c");
        let s = Files::new(d.join("data"));
        assert!(s.set_data("../x", Some("1")).is_err());
        assert!(s.get_data("a/b").is_err());
        s.set_data("Mé .a", Some("1")).unwrap();
        assert_eq!(s.get_data("Mé .a").unwrap().unwrap(), "1");
        assert!(d.join("data/Mé__a.json").exists());
        s.set_data("Mé .a", None).unwrap();
        s.set_data("Mé .a", None).unwrap();
        assert_eq!(s.get_data("Mé .a").unwrap(), None);
        fs::write(d.join("data/recent.json"), "{broken").unwrap();
        assert_eq!(s.get_data("recent").unwrap(), None);
    }
    #[test]
    fn a_video_appears_only_when_done() {
        let d = tmp("d");
        let s = Files::new(d.join("data"));
        let f = d.join("o.mp4");
        fs::write(&f, b"old").unwrap();
        let w = s.writer(f.clone()).unwrap();
        s.write(w, b"cd", 2).unwrap();
        s.write(w, b"ab", 0).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"old");
        assert!(!s.was_made(&text(&f)));
        s.close(w, true).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"abcd");
        assert!(s.was_made(&text(&f)) && s.write(w, b"x", 0).is_err());
        let w = s.writer(d.join("p.mp4")).unwrap();
        s.close(w, false).unwrap();
        assert!(!d.join("p.mp4.part").exists() && !d.join("p.mp4").exists());
        s.allow(&text(&f));
        assert!(s.writer(f).is_err());
    }
    #[test]
    fn betas_are_only_for_those_who_asked() {
        let l = serde_json::json!([{"tag_name": "v0.6.1", "prerelease": true}, {"tag_name": "v0.7.0", "draft": true}, {"tag_name": "v0.5.0", "prerelease": false}]);
        assert_eq!(latest(&l, true).unwrap(), "0.6.1");
        assert_eq!(latest(&l, false).unwrap(), "0.5.0");
        assert_eq!(latest(&l[2], false).unwrap(), "0.5.0");
        assert_eq!(latest(&serde_json::json!({"message": "slow down"}), true), None);
    }
    #[test]
    fn small_things() {
        assert!(newer("v0.10.0", "0.9.9") && !newer("0.4.0", "0.4.0") && !newer("0.3.9", "0.4"));
        assert_eq!(range("bytes=2-4", 10), Some((2, 5)));
        assert_eq!(range("bytes=2-", 10), Some((2, 10)));
        assert_eq!(range("bytes=-3", 10), Some((7, 10)));
        assert_eq!(range("bytes=10-", 10), None);
        let r = Path::new("/r");
        assert_eq!(page_file(r, "/a%20b/c.js"), Some("/r/a b/c.js".into()));
        for b in ["/../x", "/a/%2e%2e/x", "/a%5c..%5cx", "/C:/x"] {
            assert_eq!(page_file(r, b), None, "{b}")
        }
    }
}
