param([Parameter(Mandatory)][int]$DesktopProcessId, [Parameter(Mandatory)][int]$SamplerOwnerId)
$ErrorActionPreference = 'Stop'

Add-Type @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class QingxiaoCursor {
    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    private delegate bool Visit(IntPtr window, IntPtr data);

    [DllImport("user32.dll")] private static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] private static extern bool ScreenToClient(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    public static void Sample(uint desktop, Process samplerOwner) {
        if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero) return;
        IntPtr target = IntPtr.Zero;
        long bestArea = 0;
        EnumWindows(delegate(IntPtr window, IntPtr unused) {
            uint owner;
            Rect rect;
            GetWindowThreadProcessId(window, out owner);
            if (owner != desktop || !IsWindowVisible(window) || !GetClientRect(window, out rect)) return true;
            long area = (long)rect.Right * rect.Bottom;
            if (area > bestArea) { bestArea = area; target = window; }
            return true;
        }, IntPtr.Zero);
        if (target == IntPtr.Zero) return;
        string last = null;
        while (!samplerOwner.HasExited) {
            uint owner;
            GetWindowThreadProcessId(target, out owner);
            if (owner != desktop) return;
            Point point;
            string current = IsWindowVisible(target) && !IsIconic(target) &&
                GetCursorPos(out point) && ScreenToClient(target, ref point)
                ? String.Format(System.Globalization.CultureInfo.InvariantCulture, "{0},{1}", point.X, point.Y)
                : "-";
            if (current != last) { Console.WriteLine(current); last = current; }
            Thread.Sleep(25);
        }
    }
}
'@

$dshDesktop = Get-Process -Id $DesktopProcessId
if ($dshDesktop.ProcessName -eq 'DeepSeek Harness') {
    [QingxiaoCursor]::Sample([uint32]$DesktopProcessId, (Get-Process -Id $SamplerOwnerId))
}
