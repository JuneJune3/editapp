//! Downloads through Windows' own WinHTTP, which follows the computer's proxy settings and certificates.
use crate::files::Res;

pub fn text(url: &str) -> Res<String> {
    let mut o = vec![];
    get(url, &mut |b, _| {
        o.extend_from_slice(b);
        if o.len() > 8 << 20 {
            Err("too big".into())
        } else {
            Ok(())
        }
    })?;
    Ok(String::from_utf8_lossy(&o).into_owned())
}

#[cfg(not(windows))]
pub fn get(_: &str, _: &mut dyn FnMut(&[u8], u64) -> Res<()>) -> Res<()> {
    Err("Windows only".into())
}

/** GET an https address. `on` gets each piece and the total size (0 if the server didn't say). */
#[cfg(windows)]
pub fn get(url: &str, on: &mut dyn FnMut(&[u8], u64) -> Res<()>) -> Res<()> {
    use std::ffi::c_void;
    use windows::{
        core::{w, HSTRING, PCWSTR},
        Win32::Networking::WinHttp::*,
    };
    struct H(*mut c_void);
    impl Drop for H {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let _ = WinHttpCloseHandle(self.0);
                }
            }
        }
    }
    const LOST: &str = "The download stopped. Check your internet and try again.";
    let lost = |_| LOST.to_string();
    let h = |p: *mut c_void| if p.is_null() { Err(LOST.to_string()) } else { Ok(H(p)) };
    let (host, path) = url.strip_prefix("https://").and_then(|r| r.split_once('/')).ok_or("bad address")?;
    let (host, path) = (HSTRING::from(host), HSTRING::from(format!("/{path}")));
    unsafe {
        let s = h(WinHttpOpen(w!("EditApp"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?;
        let c = h(WinHttpConnect(s.0, &host, INTERNET_DEFAULT_HTTPS_PORT, 0))?;
        let r = h(WinHttpOpenRequest(c.0, w!("GET"), &path, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), WINHTTP_FLAG_SECURE))?;
        WinHttpSendRequest(r.0, None, None, 0, 0, 0).map_err(lost)?;
        WinHttpReceiveResponse(r.0, std::ptr::null_mut()).map_err(lost)?;
        let num = |q: u32| {
            let (mut b, mut n) = ([0u16; 32], 64u32);
            WinHttpQueryHeaders(r.0, q, PCWSTR::null(), Some(b.as_mut_ptr().cast()), &mut n, std::ptr::null_mut())
                .ok()
                .and_then(|_| String::from_utf16_lossy(&b[..n as usize / 2]).trim().parse::<u64>().ok())
        };
        let code = num(WINHTTP_QUERY_STATUS_CODE).unwrap_or(0);
        if code != 200 {
            return Err(format!("Download failed ({code})."));
        }
        let total = num(WINHTTP_QUERY_CONTENT_LENGTH).unwrap_or(0);
        let mut b = vec![0u8; 1 << 16];
        let mut got = 0u64;
        loop {
            let mut n = 0;
            WinHttpReadData(r.0, b.as_mut_ptr().cast(), b.len() as u32, &mut n).map_err(lost)?;
            if n == 0 {
                break;
            }
            got += n as u64;
            on(&b[..n as usize], total)?
        }
        if total > 0 && got != total {
            return Err(LOST.into());
        }
        Ok(())
    }
}
