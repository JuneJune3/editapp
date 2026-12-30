//! Paste a YouTube or Twitch link and get the video on this computer, to cut clips from.
//! Uses yt-dlp (public domain) and FFmpeg (GPL build, run as a separate program), downloaded once
//! from their official GitHub releases and checked against the published SHA-256 sums.
use crate::{files::Res, http};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime},
};

const YT_REL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
const YT_FILE: &str = "yt-dlp.exe";
const FF_REL: &str = "https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/";
const FF_FILE: &str = "ffmpeg-master-latest-win64-gpl.zip";
pub type Send_ = Arc<dyn Fn(Value) + Send + Sync>;

/** Links we accept: YouTube and Twitch only (tests may also use a local server). */
pub fn ok_link(u: &str, test: bool) -> Option<String> {
    let u = u.trim();
    let low = u.to_ascii_lowercase();
    let rest = low.strip_prefix("https://").or_else(|| low.strip_prefix("http://"))?;
    if !u.is_ascii() || u.chars().any(|c| c.is_ascii_control() || " \\\"'<>^`{|}".contains(c)) {
        return None;
    }
    let auth = rest.split(['/', '?', '#']).next()?;
    if auth.contains('@') {
        return None;
    }
    let host = auth.split(':').next()?;
    let h = ["www.", "m.", "music."].iter().find_map(|p| host.strip_prefix(p)).unwrap_or(host);
    let ok = ["youtube.com", "youtu.be", "youtube-nocookie.com", "twitch.tv"].contains(&h)
        || h.ends_with(".twitch.tv")
        || test && h == "127.0.0.1";
    ok.then(|| u.to_string())
}
fn find_sum(list: &str, file: &str) -> Res<String> {
    list.lines()
        .filter_map(|l| l.trim().split_once(char::is_whitespace))
        .find(|(_, f)| f.trim().trim_start_matches('*') == file)
        .map(|(h, _)| h.to_lowercase())
        .ok_or_else(|| "Couldn’t check the download.".into())
}
fn clock(s: f64) -> String {
    let n = s.max(0.) as u64;
    format!("{}:{:02}:{:02}", n / 3600, n / 60 % 60, n % 60)
}
fn friendly(e: &str) -> String {
    let l = e.to_lowercase();
    let has = |w: &[&str]| w.iter().any(|w| l.contains(w));
    if has(&["not a bot"]) {
        return "YouTube is asking for a sign-in check right now. Try again in a while.".into();
    }
    if has(&["private", "members-only", "sign in to confirm your age", "age-restricted"]) {
        return "That video is private, members-only or age-restricted, so it can’t be downloaded.".into();
    }
    if has(&["unavailable", "does not exist", "404"]) {
        return "That video isn’t available.".into();
    }
    if has(&["live event", "is live", "premiere"]) {
        return "That stream is still live. Try again once it has ended.".into();
    }
    if has(&["unable to download", "timed out", "getaddrinfo", "network"]) {
        return "The download stopped. Check your internet and try again.".into();
    }
    let m = e.trim_start_matches("ERROR:").trim_start();
    let m = if m.starts_with('[') { m.split_once("] ").map_or(m, |x| x.1) } else { m };
    format!("The video couldn’t be downloaded. {}", m.chars().take(200).collect::<String>())
}
fn quiet(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

pub struct Clip {
    tools: PathBuf,
    out: PathBuf,
    test: bool,
    setting: Mutex<()>,
    jobs: Mutex<HashSet<u32>>,
    killed: Mutex<HashSet<u32>>,
    id: AtomicU64,
}
impl Clip {
    pub fn new(tools: PathBuf, videos: PathBuf, test: bool) -> Self {
        Self {
            tools,
            out: videos.join("EditApp downloads"),
            test,
            setting: Mutex::new(()),
            jobs: Default::default(),
            killed: Default::default(),
            id: AtomicU64::new(0),
        }
    }
    fn yt(&self) -> PathBuf {
        self.tools.join("yt-dlp.exe")
    }
    fn ff(&self) -> PathBuf {
        self.tools.join("ffmpeg.exe")
    }
    pub fn out(&self) -> &Path {
        &self.out
    }
    pub fn ready(&self) -> bool {
        self.yt().exists() && self.ff().exists()
    }

    /** Download to a file with progress, then check its SHA-256. */
    fn fetch(&self, url: &str, to: &Path, want: &str, on: &dyn Fn(u64, u64)) -> Res<()> {
        let tmp = to.with_extension("part");
        let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        let (mut h, mut got, mut said) = (Sha256::new(), 0u64, 0u64);
        let r = http::get(url, &mut |b, total| {
            h.update(b);
            got += b.len() as u64;
            if got - said > 1 << 19 || got == total {
                said = got;
                on(got, total)
            }
            f.write_all(b).map_err(|e| e.to_string())
        });
        drop(f);
        if let Err(e) = r {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
        let sum: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if sum != want {
            let _ = fs::remove_file(&tmp);
            return Err("The download didn’t match its checksum, so it was thrown away. Try again.".into());
        }
        fs::rename(tmp, to).map_err(|e| e.to_string())
    }
    /** One-time setup: about 80 MB. */
    pub fn setup(&self, send: &Send_) -> Res<()> {
        let _one = self.setting.lock().unwrap_or_else(|e| e.into_inner());
        let io = |e: std::io::Error| e.to_string();
        fs::create_dir_all(&self.tools).map_err(io)?;
        let tell = |t: &'static str| {
            let s = send.clone();
            move |done: u64, total: u64| s(json!({"stage": "tool", "text": t, "done": done, "total": total}))
        };
        if !self.yt().exists() {
            let h = find_sum(&http::text(&format!("{YT_REL}SHA2-256SUMS"))?, YT_FILE)?;
            self.fetch(&format!("{YT_REL}{YT_FILE}"), &self.yt(), &h, &tell("Getting the downloader"))?
        }
        if !self.ff().exists() {
            let h = find_sum(&http::text(&format!("{FF_REL}checksums.sha256"))?, FF_FILE)?;
            let arc = self.tools.join(FF_FILE);
            self.fetch(&format!("{FF_REL}{FF_FILE}"), &arc, &h, &tell("Getting the video converter"))?;
            tell("Unpacking")(1, 1);
            let tmp = self.tools.join("ff-tmp");
            let _ = fs::remove_dir_all(&tmp);
            fs::create_dir(&tmp).map_err(io)?;
            // Windows 10 and later ship tar.exe, which also opens zip files
            let tar = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or("C:\\Windows".into())).join("System32\\tar.exe");
            if !quiet(Command::new(tar).arg("-xf").arg(&arc).arg("-C").arg(&tmp)).status().map_err(io)?.success() {
                return Err("The video converter couldn’t be unpacked.".into());
            }
            let dir = fs::read_dir(&tmp).map_err(io)?.next().ok_or("The video converter couldn’t be unpacked.")?.map_err(io)?.path();
            fs::rename(dir.join("bin").join("ffmpeg.exe"), self.ff()).map_err(io)?;
            let _ = fs::remove_dir_all(&tmp);
            let _ = fs::remove_file(&arc);
        }
        Ok(())
    }
    /** YouTube changes often; keep yt-dlp fresh (checked at most every 3 days). An old copy still works most of the time. */
    fn freshen(&self) {
        let Ok(m) = fs::metadata(self.yt()).and_then(|m| m.modified()) else { return };
        if SystemTime::now().duration_since(m).unwrap_or_default() < Duration::from_secs(3 * 86400) {
            return;
        }
        if let Ok(mut c) = quiet(Command::new(self.yt()).arg("-U").stdout(Stdio::null()).stderr(Stdio::null())).spawn() {
            for _ in 0..120 {
                if !matches!(c.try_wait(), Ok(None)) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(500))
            }
            let _ = c.kill();
            let _ = c.wait();
        }
        if let Ok(f) = fs::File::options().write(true).open(self.yt()) {
            let _ = f.set_modified(SystemTime::now());
        }
    }
    /** Download a video, or part of it. Gives back the saved file's path. */
    pub fn get(&self, link: &str, part: Option<(f64, f64)>, quality: f64, send: &Send_) -> Res<String> {
        let url = ok_link(link, self.test).ok_or("Paste a YouTube or Twitch link.")?;
        if !self.ready() {
            self.setup(send)?
        }
        send(json!({"stage": "prep", "text": "Getting ready…"}));
        self.freshen();
        fs::create_dir_all(&self.out).map_err(|e| e.to_string())?;
        let h = if quality > 0. { quality.clamp(360., 2160.) as u32 } else { 1080 };
        let mut c = Command::new(self.yt());
        c.args([
            "--no-playlist",
            "--newline",
            "--no-colors",
            "--no-mtime",
            "--restrict-filenames",
            "--windows-filenames",
            "--encoding",
            "utf-8",
            "--ffmpeg-location",
        ])
        .arg(&self.tools)
        .args([
            "-f",
            &format!("bv*[height<={h}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<={h}]+ba/b[height<={h}]/b"),
            "-S",
            "vcodec:h264,acodec:aac",
            "--merge-output-format",
            "mp4",
            "--remux-video",
            "mp4",
            "-o",
        ])
        .arg(format!("{}\\%(title).80B [%(id)s].%(ext)s", self.out.to_string_lossy().replace('%', "%%")))
        .args([
            "--print",
            "after_move:filepath",
            "--progress",
            "--progress-template",
            "download:EAP %(progress._percent_str)s|%(progress._eta_str)s|%(progress._speed_str)s",
        ]);
        if let Some((a, b)) = part.filter(|(a, b)| b > a) {
            c.args(["--download-sections", &format!("*{}-{}", clock(a), clock(b)), "--force-keyframes-at-cuts"]);
        }
        c.arg("--").arg(url).current_dir(&self.out).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let id = self.id.fetch_add(1, Ordering::Relaxed) + 1;
        let mut p = quiet(&mut c).spawn().map_err(|e| e.to_string())?;
        let pid = p.id();
        self.jobs.lock().unwrap().insert(pid);
        send(json!({"stage": "start", "id": id}));
        let mut errs = p.stderr.take().unwrap();
        let err = std::thread::spawn(move || {
            let mut b = vec![];
            let _ = errs.read_to_end(&mut b);
            String::from_utf8_lossy(&b).into_owned()
        });
        let (mut file, mut parts) = (String::new(), 0);
        let mut out = BufReader::new(p.stdout.take().unwrap());
        let mut raw = vec![];
        while {
            raw.clear();
            out.read_until(b'\n', &mut raw).unwrap_or(0) > 0
        } {
            let s = String::from_utf8_lossy(&raw);
            let s = s.trim();
            if let Some(r) = s.strip_prefix("EAP ") {
                let mut i = r.split('|').map(str::trim);
                let pct = i.next().unwrap_or("").trim_end_matches('%').parse::<f64>().unwrap_or(0.);
                send(
                    json!({"stage": "down", "id": id, "text": if parts > 1 { "Downloading the sound" } else { "Downloading" }, "pct": pct, "eta": i.next(), "speed": i.next()}),
                )
            } else if s.starts_with("[download] Destination") {
                parts += 1
            } else if ["[Merger]", "[VideoRemuxer]", "[FixupM3u8]"].iter().any(|k| s.starts_with(k)) {
                send(json!({"stage": "merge", "id": id, "text": "Putting it together…"}))
            } else if Path::new(s).is_absolute() && ["mp4", "mkv", "webm"].contains(&crate::files::ext(Path::new(s)).as_str()) {
                file = s.into()
            }
        }
        let good = p.wait().map(|s| s.success()).unwrap_or(false);
        self.jobs.lock().unwrap().remove(&pid);
        let e = err.join().unwrap_or_default();
        if self.killed.lock().unwrap().remove(&pid) {
            return Err("cancelled".into());
        }
        if good && !file.is_empty() {
            return Ok(file);
        }
        let e = e.trim();
        Err(friendly(e.lines().rfind(|l| l.contains("ERROR")).or(e.lines().last()).unwrap_or("")))
    }
    /** Stops yt-dlp and everything it started. */
    pub fn cancel(&self) {
        for p in self.jobs.lock().unwrap().iter() {
            self.killed.lock().unwrap().insert(*p);
            let _ = quiet(Command::new("taskkill").args(["/PID", &p.to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()))
                .status();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links() {
        for l in [
            "https://www.youtube.com/watch?v=abc&t=5",
            "https://youtu.be/abc",
            " https://m.youtube.com/shorts/x ",
            "https://clips.twitch.tv/x",
            "https://www.twitch.tv/videos/1",
            "HTTPS://YouTube.com/x",
        ] {
            assert!(ok_link(l, false).is_some(), "{l}")
        }
        for l in [
            "https://example.com/",
            "https://youtube.com.evil.com/",
            "https://youtube.com@evil.com/",
            "https://evil.com/?youtube.com",
            "file:///c:/x",
            "javascript:1",
            "https://evilyoutube.com/",
            "https://youtube.com\\@evil.com/",
            "http://127.0.0.1:9/a",
        ] {
            assert!(ok_link(l, false).is_none(), "{l}")
        }
        assert!(ok_link("http://127.0.0.1:9/a", true).is_some());
    }
    #[test]
    fn words() {
        assert_eq!(find_sum("AB12  yt-dlp\ncd34 *yt-dlp.exe\n", "yt-dlp.exe").unwrap(), "cd34");
        assert_eq!(clock(3725.9), "1:02:05");
        assert!(friendly("ERROR: [youtube] abc: Private video").contains("private"));
        assert!(friendly("ERROR: [youtube] a: Sign in to confirm you’re not a bot").contains("sign-in check"));
        assert_eq!(friendly("ERROR: [x] odd"), "The video couldn’t be downloaded. odd")
    }
}
