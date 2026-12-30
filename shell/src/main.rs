// EditApp for Windows: a window, files and dialogs around the page in dist/. The page itself runs in WebView2,
// the browser engine Windows already has. Everything the page can ask for is listed in bridge.js.
#![windows_subsystem = "windows"]
#![cfg_attr(not(windows), allow(dead_code, unused_imports))]
mod clip;
mod files;
mod http;
#[cfg(windows)]
mod win;

#[cfg(windows)]
fn main() {
    win::run()
}
#[cfg(not(windows))]
fn main() {
    eprintln!("On this system EditApp runs in the browser: https://editapp.pages.dev/app/")
}
