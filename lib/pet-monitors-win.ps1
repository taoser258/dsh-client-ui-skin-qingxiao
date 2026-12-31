$ErrorActionPreference = 'Stop'

Add-Type @'
using System.Runtime.InteropServices;
public static class QingxiaoMonitorsDpi {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
}
'@

[QingxiaoMonitorsDpi]::SetProcessDPIAware() | Out-Null
Add-Type -AssemblyName System.Windows.Forms

$screens = [System.Windows.Forms.Screen]::AllScreens | Sort-Object `
    @{ Expression = { if ($_.Primary) { 0 } else { 1 } } }, `
    @{ Expression = { $_.Bounds.X } }, `
    @{ Expression = { $_.Bounds.Y } }

$monitors = @()
foreach ($screen in $screens) {
    $monitors += [ordered]@{
        primary = [bool]$screen.Primary
        bounds = [ordered]@{
            left = $screen.Bounds.X
            top = $screen.Bounds.Y
            width = $screen.Bounds.Width
            height = $screen.Bounds.Height
        }
        workArea = [ordered]@{
            left = $screen.WorkingArea.X
            top = $screen.WorkingArea.Y
            width = $screen.WorkingArea.Width
            height = $screen.WorkingArea.Height
        }
    }
}

[ordered]@{
    dpi = [int][QingxiaoMonitorsDpi]::GetDpiForSystem()
    monitors = $monitors
} | ConvertTo-Json -Depth 6 -Compress
