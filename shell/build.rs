// Takes the version from package.json, so there is one place to change it, and gives the program its icon and details.
fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rerun-if-changed=icon.ico");
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string("../package.json").unwrap()).unwrap();
    let v = v["version"].as_str().unwrap().to_string();
    println!("cargo:rustc-env=EA_VERSION={v}");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let n: Vec<u64> = v.split('.').map(|x| x.parse().unwrap_or(0)).collect();
        let num = n[0] << 48 | n[1] << 32 | n[2] << 16;
        let mut r = winresource::WindowsResource::new();
        r.set_icon("icon.ico")
            .set("ProductName", "EditApp")
            .set("FileDescription", "EditApp")
            .set("CompanyName", "JuneJune3")
            .set("LegalCopyright", "MIT License")
            .set("ProductVersion", &v)
            .set("FileVersion", &v);
        r.set_version_info(winresource::VersionInfo::PRODUCTVERSION, num).set_version_info(winresource::VersionInfo::FILEVERSION, num);
        r.set_manifest(r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
<dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
<application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness><longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware><activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage></windowsSettings></application>
</assembly>"#);
        r.compile().unwrap();
    }
}
