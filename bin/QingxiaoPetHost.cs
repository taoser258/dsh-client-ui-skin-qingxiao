using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

public static class QingxiaoPetHost
{
    const int GWL_EXSTYLE = -20;
    const long WS_EX_TRANSPARENT = 0x20L;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_NOZORDER = 0x0004;
    const uint SWP_NOACTIVATE = 0x0010;
    const uint SWP_FRAMECHANGED = 0x0020;
    const uint MONITOR_DEFAULTTONEAREST = 2;
    const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const int DWMWA_CLOAKED = 14;
    const int WS_EX_TOOLWINDOW = 0x80;
    const long MAX_LOG_BYTES = 1024 * 1024;

    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct MONITORINFO
    {
        public int Size;
        public RECT Monitor;
        public RECT Work;
        public int Flags;
    }

    [DllImport("user32.dll")]
    static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")]
    static extern bool ScreenToClient(IntPtr hWnd, ref POINT point);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int index);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    static extern int GetWindowLong32(IntPtr hWnd, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int index, IntPtr value);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
    static extern int SetWindowLong32(IntPtr hWnd, int index, int value);
    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")]
    static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")]
    static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
    [DllImport("user32.dll")]
    static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")]
    static extern int DwmGetWindowAttributeRect(IntPtr hWnd, int attribute, out RECT rect, int size);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")]
    static extern int DwmGetWindowAttributeInt(IntPtr hWnd, int attribute, out int value, int size);

    static IntPtr GetStyle(IntPtr hWnd)
    {
        return IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, GWL_EXSTYLE) : new IntPtr(GetWindowLong32(hWnd, GWL_EXSTYLE));
    }

    static void SetStyle(IntPtr hWnd, IntPtr value)
    {
        if (IntPtr.Size == 8) SetWindowLongPtr64(hWnd, GWL_EXSTYLE, value);
        else SetWindowLong32(hWnd, GWL_EXSTYLE, value.ToInt32());
    }

    static bool ReadBool(string path, string key, bool fallback)
    {
        try
        {
            if (String.IsNullOrWhiteSpace(path) || !File.Exists(path)) return fallback;
            var match = Regex.Match(File.ReadAllText(path), "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)");
            return match.Success ? match.Groups[1].Value == "true" : fallback;
        }
        catch { return fallback; }
    }

    static bool ReadBoolText(string text, string key, bool fallback)
    {
        var match = Regex.Match(text ?? "", "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)");
        return match.Success ? match.Groups[1].Value == "true" : fallback;
    }

    static bool Bounds(IntPtr hWnd, out RECT bounds, out RECT outer)
    {
        bounds = new RECT();
        outer = new RECT();
        bool hasOuter = GetWindowRect(hWnd, out outer);
        if (DwmGetWindowAttributeRect(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out bounds, Marshal.SizeOf(typeof(RECT))) == 0)
            return hasOuter;
        bounds = outer;
        return hasOuter;
    }

    static bool IsMaximizedBorderFrame(RECT extended, RECT outer)
    {
        return Math.Abs(extended.Left - outer.Left) > 2 || Math.Abs(extended.Top - outer.Top) > 2
            || Math.Abs(extended.Right - outer.Right) > 2 || Math.Abs(extended.Bottom - outer.Bottom) > 2;
    }

    static bool HasFullscreenApplication(uint ownerPid)
    {
        bool found = false;
        IntPtr shell = GetShellWindow();
        IntPtr desktop = GetDesktopWindow();
        EnumWindows((hWnd, _) =>
        {
            if (found || hWnd == IntPtr.Zero || hWnd == shell || hWnd == desktop) return true;
            if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == ownerPid) return true;
            if ((GetStyle(hWnd).ToInt64() & WS_EX_TOOLWINDOW) != 0) return true;
            int cloaked;
            if (DwmGetWindowAttributeInt(hWnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            RECT bounds, outer;
            if (!Bounds(hWnd, out bounds, out outer)) return true;
            if (IsZoomed(hWnd) && IsMaximizedBorderFrame(bounds, outer)) return true;
            if (bounds.Right - bounds.Left < 320 || bounds.Bottom - bounds.Top < 240) return true;
            IntPtr monitor = MonitorFromWindow(hWnd, MONITOR_DEFAULTTONEAREST);
            var info = new MONITORINFO { Size = Marshal.SizeOf(typeof(MONITORINFO)) };
            if (monitor == IntPtr.Zero || !GetMonitorInfo(monitor, ref info)) return true;
            bool covers = bounds.Left <= info.Monitor.Left + 2 && bounds.Top <= info.Monitor.Top + 2
                && bounds.Right >= info.Monitor.Right - 2 && bounds.Bottom >= info.Monitor.Bottom - 2;
            if (covers) found = true;
            return true;
        }, IntPtr.Zero);
        return found;
    }

    static void Log(string dir, string message)
    {
        try
        {
            if (String.IsNullOrWhiteSpace(dir)) return;
            var path = Path.Combine(dir, "host.log");
            var info = new FileInfo(path);
            if (info.Exists && info.Length > MAX_LOG_BYTES)
            {
                var previous = path + ".old";
                if (File.Exists(previous)) File.Delete(previous);
                File.Move(path, previous);
            }
            File.AppendAllText(path, DateTime.Now.ToString("s") + " " + message + Environment.NewLine);
        }
        catch { }
    }

    static string StableKey(string value)
    {
        using (var sha = SHA256.Create())
        {
            var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(value ?? "qingxiao"));
            return BitConverter.ToString(hash).Replace("-", "").Substring(0, 24);
        }
    }

    [STAThread]
    public static void Main(string[] args)
    {
        string url = null, dataDir = null, prefs = null;
        int parentPid = 0;
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--data-dir" && i + 1 < args.Length) dataDir = args[++i];
            else if (args[i] == "--prefs" && i + 1 < args.Length) prefs = args[++i];
            else if (args[i] == "--parent-pid" && i + 1 < args.Length) Int32.TryParse(args[++i], out parentPid);
            else if (!args[i].StartsWith("--") && url == null) url = args[i];
        }
        if (String.IsNullOrWhiteSpace(url))
        {
            Environment.Exit(2);
            return;
        }
        if (!String.IsNullOrWhiteSpace(dataDir)) Directory.CreateDirectory(dataDir);
        var mutexName = "Local\\QingxiaoPetHost-" + StableKey(prefs ?? dataDir ?? url);
        bool ownsMutex;
        var instanceMutex = new Mutex(true, mutexName, out ownsMutex);
        if (!ownsMutex)
        {
            Log(dataDir, "another host instance is already running");
            instanceMutex.Dispose();
            Environment.Exit(4);
            return;
        }
        Process parentProcess = null;
        if (parentPid > 0)
        {
            try { parentProcess = Process.GetProcessById(parentPid); }
            catch
            {
                Log(dataDir, "parent process is not available");
                instanceMutex.Dispose();
                Environment.Exit(5);
                return;
            }
        }

        bool alwaysOnTop = ReadBool(prefs, "alwaysOnTop", true);
        bool autoHideFullscreen = ReadBool(prefs, "autoHideFullscreen", true);
        DateTime prefsWriteTime = DateTime.MinValue;
        long prefsLength = -1;
        Action refreshPreferences = () =>
        {
            try
            {
                if (String.IsNullOrWhiteSpace(prefs)) return;
                var info = new FileInfo(prefs);
                if (!info.Exists)
                {
                    prefsWriteTime = DateTime.MinValue;
                    prefsLength = -1;
                    return;
                }
                if (info.LastWriteTimeUtc == prefsWriteTime && info.Length == prefsLength) return;
                var text = File.ReadAllText(prefs);
                alwaysOnTop = ReadBoolText(text, "alwaysOnTop", true);
                autoHideFullscreen = ReadBoolText(text, "autoHideFullscreen", true);
                prefsWriteTime = info.LastWriteTimeUtc;
                prefsLength = info.Length;
            }
            catch { }
        };

        var app = new Application();
        var window = new Window
        {
            WindowStyle = WindowStyle.None,
            AllowsTransparency = true,
            Background = new SolidColorBrush(Color.FromArgb(1, 0, 0, 0)),
            Topmost = alwaysOnTop,
            ShowInTaskbar = false,
            ResizeMode = ResizeMode.NoResize,
            WindowStartupLocation = WindowStartupLocation.Manual,
            ShowActivated = false,
            Left = SystemParameters.VirtualScreenLeft,
            Top = SystemParameters.VirtualScreenTop,
            Width = SystemParameters.VirtualScreenWidth,
            Height = SystemParameters.VirtualScreenHeight,
            Title = "清宵桌宠",
        };
        var view = new WebView2 { DefaultBackgroundColor = System.Drawing.Color.Transparent };
        window.Content = view;

        IntPtr handle = IntPtr.Zero;
        var clickThrough = false;
        var polling = false;
        var hiddenByFullscreen = false;
        var appliedTopmost = alwaysOnTop;
        var nextFullscreenCheck = DateTime.MinValue;
        var nextPrefsCheck = DateTime.MinValue;
        var ownerPid = (uint)Process.GetCurrentProcess().Id;
        DispatcherTimer timer = null;

        Action<bool> setClickThrough = enabled =>
        {
            if (handle == IntPtr.Zero || clickThrough == enabled) return;
            clickThrough = enabled;
            var style = GetStyle(handle).ToInt64();
            style = enabled ? (style | WS_EX_TRANSPARENT) : (style & ~WS_EX_TRANSPARENT);
            SetStyle(handle, new IntPtr(style));
            SetWindowPos(handle, IntPtr.Zero, 0, 0, 0, 0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        };

        window.SourceInitialized += (s, e) =>
        {
            handle = new WindowInteropHelper(window).Handle;
            setClickThrough(true);
        };

        window.Loaded += async (s, e) =>
        {
            try
            {
                var environment = await CoreWebView2Environment.CreateAsync(null, dataDir);
                await view.EnsureCoreWebView2Async(environment);
                view.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                view.CoreWebView2.Settings.AreDevToolsEnabled = false;
                view.CoreWebView2.Settings.IsStatusBarEnabled = false;
                var allowedOrigin = new Uri(url).GetLeftPart(UriPartial.Authority);
                view.CoreWebView2.NavigationStarting += (sender, nav) =>
                {
                    try
                    {
                        var target = new Uri(nav.Uri);
                        if (!String.Equals(target.GetLeftPart(UriPartial.Authority), allowedOrigin, StringComparison.OrdinalIgnoreCase))
                            nav.Cancel = true;
                    }
                    catch { nav.Cancel = true; }
                };
                view.CoreWebView2.NewWindowRequested += (sender, request) => { request.Handled = true; };
                view.CoreWebView2.PermissionRequested += (sender, permission) =>
                {
                    permission.State = CoreWebView2PermissionState.Deny;
                };
                view.CoreWebView2.Navigate(url);
                timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(70) };
                timer.Tick += async (sender, tick) =>
                {
                    if (polling || view.CoreWebView2 == null || handle == IntPtr.Zero) return;
                    polling = true;
                    try
                    {
                        if (parentProcess != null)
                        {
                            try
                            {
                                if (parentProcess.HasExited)
                                {
                                    Log(dataDir, "parent process exited; closing host");
                                    window.Close();
                                    return;
                                }
                            }
                            catch
                            {
                                window.Close();
                                return;
                            }
                        }
                        if (DateTime.UtcNow >= nextPrefsCheck)
                        {
                            nextPrefsCheck = DateTime.UtcNow.AddMilliseconds(350);
                            refreshPreferences();
                        }
                        var autoHide = autoHideFullscreen;
                        if (!autoHide && hiddenByFullscreen)
                        {
                            hiddenByFullscreen = false;
                            window.Show();
                        }
                        if (autoHide && DateTime.UtcNow >= nextFullscreenCheck)
                        {
                            nextFullscreenCheck = DateTime.UtcNow.AddMilliseconds(400);
                            var fullscreen = HasFullscreenApplication(ownerPid);
                            if (fullscreen && !hiddenByFullscreen)
                            {
                                hiddenByFullscreen = true;
                                setClickThrough(true);
                                window.Hide();
                                Log(dataDir, "hidden for fullscreen application");
                            }
                            else if (!fullscreen && hiddenByFullscreen)
                            {
                                hiddenByFullscreen = false;
                                window.Show();
                                Log(dataDir, "restored after fullscreen application");
                            }
                        }
                        if (hiddenByFullscreen)
                        {
                            setClickThrough(true);
                            return;
                        }
                        if (appliedTopmost != alwaysOnTop)
                        {
                            appliedTopmost = alwaysOnTop;
                            window.Topmost = appliedTopmost;
                        }
                        POINT point;
                        if (GetCursorPos(out point) && ScreenToClient(handle, ref point))
                        {
                            var result = await view.CoreWebView2.ExecuteScriptAsync(
                                "window.__QINGXIAO_PET_HIT_TEST_SCREEN__ && window.__QINGXIAO_PET_HIT_TEST_SCREEN__("
                                + point.X + "," + point.Y + ")");
                            setClickThrough(result != "true");
                        }
                        else setClickThrough(true);
                    }
                    catch { setClickThrough(true); }
                    finally { polling = false; }
                };
                timer.Start();
            }
            catch (Exception error)
            {
                Log(dataDir, "start failed: " + error);
                window.Close();
                Environment.Exit(3);
            }
        };
        window.Closed += (s, e) =>
        {
            if (timer != null) timer.Stop();
            app.Shutdown();
        };
        try
        {
            app.Run(window);
        }
        finally
        {
            try { if (ownsMutex) instanceMutex.ReleaseMutex(); } catch { }
            instanceMutex.Dispose();
            if (parentProcess != null) parentProcess.Dispose();
        }
    }
}
