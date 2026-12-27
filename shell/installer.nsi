; Makes EditApp-Setup.exe. Run through scripts/windows.mjs, which passes VERSION, FROM (the folder to pack) and OUT.
Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include x64.nsh
!include WinVer.nsh

!define ID "45d88b18-6802-53d7-b9d4-b8938e80cc2f" ; the same as in 0.3.0 and older, so Windows sees one program
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"
!define WV2 "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "EditApp"
OutFile "${OUT}"
RequestExecutionLevel user
ManifestDPIAware true
InstallDir "$LOCALAPPDATA\Programs\editapp"
InstallDirRegKey HKCU "Software\${ID}" "InstallLocation"
BrandingText "EditApp ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "EditApp"
VIAddVersionKey FileDescription "EditApp installer"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey CompanyName "JuneJune3"
VIAddVersionKey LegalCopyright "MIT License"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\EditApp.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Asks an open EditApp to close, and waits for it. It saves by itself or asks the person first.
!macro CLOSE_APP
  FindWindow $0 "EditApp"
  ${If} $0 <> 0
    SendMessage $0 ${WM_CLOSE} 0 0 /TIMEOUT=2000
    StrCpy $1 0
    ${Do}
      Sleep 250
      FindWindow $0 "EditApp"
      IntOp $1 $1 + 1
      ${If} $1 = 40
        IfSilent 0 +3
          SetErrorLevel 2
          Quit
        MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "EditApp is still open. Close it, then press Retry." IDRETRY +2
          Quit
        StrCpy $1 0
      ${EndIf}
    ${LoopUntil} $0 = 0
    Sleep 700
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "EditApp needs 64-bit Windows 10 or newer. On this computer you can use it in the browser: editapp.pages.dev/app" /SD IDOK
    Quit
  ${EndIf}
FunctionEnd

Section
  !insertmacro CLOSE_APP
  ; 0.3.0 and older brought a whole browser along. Their own uninstaller takes that out; projects are kept elsewhere and stay.
  ReadRegStr $2 HKCU "Software\${ID}" "InstallLocation"
  ${If} $2 != ""
  ${AndIf} ${FileExists} "$2\resources\app.asar"
  ${AndIf} ${FileExists} "$2\Uninstall EditApp.exe"
    DetailPrint "Removing the old version"
    InitPluginsDir
    CopyFiles /SILENT "$2\Uninstall EditApp.exe" "$PLUGINSDIR\old.exe"
    ExecWait '"$PLUGINSDIR\old.exe" /S /KEEP_APP_DATA /currentuser _?=$2' $3
    ${If} ${FileExists} "$2\resources\app.asar"
      MessageBox MB_OK|MB_ICONEXCLAMATION "The old version couldn’t be removed. Close EditApp, then run this again." /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
    Delete "$2\Uninstall EditApp.exe"
    RMDir "$2"
  ${EndIf}

  SetOutPath "$INSTDIR"
  ${If} ${FileExists} "$INSTDIR\EditApp.exe"
    RMDir /r "$INSTDIR\app"
  ${EndIf}
  File /r "${FROM}\*"

  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WV2}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\${WV2}" "pv"
  ${EndIf}
  !ifdef WEBVIEW
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    DetailPrint "Getting Microsoft Edge WebView2, which this computer doesn’t have yet"
    InitPluginsDir
    File "/oname=$PLUGINSDIR\webview.exe" "${WEBVIEW}"
    ExecWait '"$PLUGINSDIR\webview.exe" /silent /install'
  ${EndIf}
  !endif

  WriteUninstaller "$INSTDIR\Uninstall EditApp.exe"
  CreateShortCut "$DESKTOP\EditApp.lnk" "$INSTDIR\EditApp.exe"
  CreateShortCut "$SMPROGRAMS\EditApp.lnk" "$INSTDIR\EditApp.exe"
  WriteRegStr HKCU "Software\Classes\.editapp" "" "EditApp.Project"
  WriteRegStr HKCU "Software\Classes\EditApp.Project" "" "EditApp project"
  WriteRegStr HKCU "Software\Classes\EditApp.Project\DefaultIcon" "" "$INSTDIR\EditApp.exe,0"
  WriteRegStr HKCU "Software\Classes\EditApp.Project\shell\open\command" "" '"$INSTDIR\EditApp.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\editapp" "" "URL:editapp"
  WriteRegStr HKCU "Software\Classes\editapp" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\editapp\shell\open\command" "" '"$INSTDIR\EditApp.exe" "%1"'
  WriteRegStr HKCU "Software\${ID}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "EditApp"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\EditApp.exe,0"
  WriteRegStr HKCU "${UNINST}" "Publisher" "JuneJune3"
  WriteRegStr HKCU "${UNINST}" "URLInfoAbout" "https://editapp.pages.dev"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall EditApp.exe"'
  WriteRegStr HKCU "${UNINST}" "QuietUninstallString" '"$INSTDIR\Uninstall EditApp.exe" /S'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST}" "EstimatedSize" $0
  ${RefreshShellIcons}
SectionEnd

; Takes out only what was installed. Projects and settings stay in %APPDATA%\EditApp.
Section Uninstall
  !insertmacro CLOSE_APP
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\EditApp.exe"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\NOTICE.md"
  Delete "$INSTDIR\Uninstall EditApp.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\EditApp.lnk"
  Delete "$SMPROGRAMS\EditApp.lnk"
  DeleteRegKey HKCU "Software\Classes\.editapp"
  DeleteRegKey HKCU "Software\Classes\EditApp.Project"
  DeleteRegKey HKCU "Software\Classes\editapp"
  DeleteRegKey HKCU "Software\${ID}"
  DeleteRegKey HKCU "${UNINST}"
  ${RefreshShellIcons}
SectionEnd
