# The window itself, with a real mouse: dragging it by the top bar, sizing it by the top edge, maximizing by double click.
param([string]$exe, [string]$out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W { public struct R { public int L, T, Rr, B; }
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
'@
[void][W]::SetProcessDPIAware(); $script:bad = 0
function Say($n, $v, $i) { if (!$v) { $script:bad++ }; "$(if ($v) { 'ok  ' } else { 'FAIL' }) $n $i" }
function Shot($n) { $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $p = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($p); $g.CopyFromScreen(0, 0, 0, 0, $p.Size); $p.Save("$out\$n.png") }
function Rect { $r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r); $r }
function Drag([int]$x, [int]$y, [int]$dx, [int]$dy) { [void][W]::SetCursorPos($x, $y); Start-Sleep -m 300; [W]::mouse_event(2, 0, 0, 0, 0); for ($i = 1; $i -le 10; $i++) { Start-Sleep -m 40; [void][W]::SetCursorPos($x + $dx * $i / 10, $y + $dy * $i / 10) }; Start-Sleep -m 200; [W]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -m 800 }
$env:EDITAPP_TEST = '1'; $env:EDITAPP_ARGS = '--use-angle=swiftshader --enable-unsafe-swiftshader'; $d = "$out\window"; Remove-Item $d -Recurse -Force -ea 0; [void](mkdir $d -Force)
$p = Start-Process $exe -ArgumentList "--user-data-dir=$d" -PassThru; Start-Sleep 9; $h = [W]::FindWindow('EditApp', [NullString]::Value); Say 'the window is there' ($h -ne 0); Shot 'window-1'
[void][W]::MoveWindow($h, 0, 0, 900, 500, $true); Start-Sleep 1; $a = Rect; Say 'it keeps a smallest size' (($a.Rr - $a.L) -ge 1080 -and ($a.B - $a.T) -ge 640) "$($a.Rr - $a.L)x$($a.B - $a.T)"
Drag 520 22 40 60; $b = Rect; Say 'the top bar moves the window' (($b.T - $a.T) -in 55..65) "$($a.T) to $($b.T)"
Drag ($b.L + 400) ($b.T + 1) 0 -30; $c = Rect; Say 'the top edge changes its size' (($b.T - $c.T) -in 25..35 -and $b.B -eq $c.B) "$($b.T) to $($c.T)"; Shot 'window-2'
[void][W]::SetCursorPos($c.L + 500, $c.T + 22); 1..2 | % { [W]::mouse_event(2, 0, 0, 0, 0); [W]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -m 90 }; Start-Sleep 1; Say 'a double click maximizes it' ([W]::IsZoomed($h)); Shot 'window-3'
[void]$p.CloseMainWindow(); Say 'it closes when Windows asks' $p.WaitForExit(9000); if (!$p.HasExited) { $p.Kill() }
if ($script:bad) { "$($script:bad) FAILED"; exit 1 } else { 'all passed' }
