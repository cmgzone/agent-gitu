param()

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$csharpSource = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

namespace GituHostDesktop {
  public class NativeHelper {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
      public int X;
      public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
      public int Left;
      public int Top;
      public int Right;
      public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
      public uint type;
      public InputUnion u;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
      [FieldOffset(0)] public MOUSEINPUT mi;
      [FieldOffset(0)] public KEYBDINPUT ki;
      [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
      public int dx;
      public int dy;
      public uint mouseData;
      public uint dwFlags;
      public uint time;
      public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
      public ushort wVk;
      public ushort wScan;
      public uint dwFlags;
      public uint time;
      public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT {
      public uint uMsg;
      public ushort wParamL;
      public ushort wParamH;
    }

    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;

    const uint MOUSEEVENTF_MOVE = 0x0001;
    const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    const uint MOUSEEVENTF_LEFTUP = 0x0004;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    const uint MOUSEEVENTF_WHEEL = 0x0800;
    const uint MOUSEEVENTF_HWHEEL = 0x1000;
    const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;

    const int SM_XVIRTUALSCREEN = 76;
    const int SM_YVIRTUALSCREEN = 77;
    const int SM_CXVIRTUALSCREEN = 78;
    const int SM_CYVIRTUALSCREEN = 79;

    const uint DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const uint DWMWA_CLOAKED = 14;
    const uint GW_OWNER = 4;
    const int SW_RESTORE = 9;
    const int SW_SHOW = 5;
    const uint PW_RENDERFULLCONTENT = 2;

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

    [DllImport("user32.dll")]
    static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();

    [DllImport("kernel32.dll")]
    static extern uint SetThreadExecutionState(uint esFlags);

    const uint ES_SYSTEM_REQUIRED = 0x00000001;
    const uint ES_DISPLAY_REQUIRED = 0x00000002;

    public static void KeepAwake() {
      try { SetThreadExecutionState(ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED); } catch { }
    }

    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out RECT pvAttribute, int cbAttribute);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("winmm.dll")]
    static extern uint timeBeginPeriod(uint uPeriod);

    [DllImport("winmm.dll")]
    static extern uint timeEndPeriod(uint uPeriod);

    public static void InitDpi() {
      try {
        if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
          SetProcessDPIAware();
        }
      } catch {
        try { SetProcessDPIAware(); } catch { }
      }
    }

    public static Dictionary<string, object> GetForegroundWindowInfo() {
      IntPtr fg = GetForegroundWindow();
      return DescribeWindow(fg);
    }

    public static Dictionary<string, object> GetCursorState() {
      POINT pt;
      GetCursorPos(out pt);
      bool escDown = (GetAsyncKeyState(0x1B) & 0x8000) != 0;
      return new Dictionary<string, object> {
        { "x", pt.X },
        { "y", pt.Y },
        { "escDown", escDown }
      };
    }

    static bool TryGetBounds(IntPtr hwnd, out RECT rect) {
      if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out rect, Marshal.SizeOf(typeof(RECT))) == 0) {
        if (rect.Right > rect.Left && rect.Bottom > rect.Top) return true;
      }
      return GetWindowRect(hwnd, out rect) && rect.Right > rect.Left && rect.Bottom > rect.Top;
    }

    public static Dictionary<string, object> DescribeWindow(IntPtr hwnd) {
      if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return null;
      int len = GetWindowTextLength(hwnd);
      var titleSb = new StringBuilder(Math.Max(len + 1, 1));
      if (len > 0) GetWindowText(hwnd, titleSb, titleSb.Capacity);
      string title = titleSb.ToString().Trim();

      var clsSb = new StringBuilder(128);
      GetClassName(hwnd, clsSb, clsSb.Capacity);
      string cls = clsSb.ToString();

      uint pid = 0;
      GetWindowThreadProcessId(hwnd, out pid);
      string procName = "";
      try {
        if (pid > 0) procName = Process.GetProcessById((int)pid).ProcessName;
      } catch { }

      RECT rect;
      bool hasRect = TryGetBounds(hwnd, out rect);
      int w = hasRect ? Math.Max(0, rect.Right - rect.Left) : 0;
      int h = hasRect ? Math.Max(0, rect.Bottom - rect.Top) : 0;

      return new Dictionary<string, object> {
        { "hwnd", hwnd.ToInt64() },
        { "title", title },
        { "className", cls },
        { "pid", (int)pid },
        { "processName", procName },
        { "minimized", IsIconic(hwnd) },
        { "bounds", new Dictionary<string, object> {
          { "x", hasRect ? rect.Left : 0 },
          { "y", hasRect ? rect.Top : 0 },
          { "width", w },
          { "height", h }
        } }
      };
    }

    public static List<Dictionary<string, object>> ListWindows() {
      var list = new List<Dictionary<string, object>>();
      IntPtr fg = GetForegroundWindow();
      EnumWindows((hwnd, lParam) => {
        if (!IsWindowVisible(hwnd)) return true;
        int cloaked = 0;
        if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int))) == 0 && cloaked != 0) {
          return true;
        }
        int len = GetWindowTextLength(hwnd);
        if (len <= 0) return true;
        var info = DescribeWindow(hwnd);
        if (info == null) return true;
        string title = (string)info["title"];
        if (string.IsNullOrWhiteSpace(title)) return true;
        string cls = (string)info["className"];
        if (cls == "Shell_TrayWnd" || cls == "Progman" || cls == "WorkerW" || cls == "Windows.UI.Core.CoreWindow") return true;
        var b = (Dictionary<string, object>)info["bounds"];
        int w = (int)b["width"];
        int h = (int)b["height"];
        if (w < 80 || h < 50) return true;
        info["active"] = (hwnd == fg);
        info["hasOwner"] = (GetWindow(hwnd, GW_OWNER) != IntPtr.Zero);
        list.Add(info);
        return true;
      }, IntPtr.Zero);
      return list;
    }

    public static List<Dictionary<string, object>> ListMonitors() {
      var screens = Screen.AllScreens;
      var outList = new List<Dictionary<string, object>>();
      for (int i = 0; i < screens.Length; i++) {
        var s = screens[i];
        outList.Add(new Dictionary<string, object> {
          { "index", i },
          { "primary", s.Primary },
          { "deviceName", s.DeviceName },
          { "x", s.Bounds.X },
          { "y", s.Bounds.Y },
          { "width", s.Bounds.Width },
          { "height", s.Bounds.Height }
        });
      }
      return outList;
    }

    static bool IsPikpamOrOverlayWindow(IntPtr hwnd) {
      if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
      var info = DescribeWindow(hwnd);
      if (info == null) return false;
      string proc = ((string)info["processName"]).ToLowerInvariant();
      string title = ((string)info["title"]).ToLowerInvariant();
      if (proc == "pikpam" || proc == "cua-driver") return true;
      if (title == "pikfly" || title == "pikfly overlay") return true;
      return false;
    }

    public static IntPtr FindBestTargetWindow(long hwndVal, bool skipPikpam) {
      if (hwndVal != 0) {
        IntPtr h = new IntPtr(hwndVal);
        if (IsWindow(h)) return h;
      }
      IntPtr fg = GetForegroundWindow();
      if (fg != IntPtr.Zero && IsWindow(fg) && (!skipPikpam || !IsPikpamOrOverlayWindow(fg))) {
        return fg;
      }
      var wins = ListWindows();
      foreach (var w in wins) {
        bool minimized = (bool)w["minimized"];
        if (minimized) continue;
        string proc = ((string)w["processName"]).ToLowerInvariant();
        string title = ((string)w["title"]).ToLowerInvariant();
        if (skipPikpam && (proc == "pikpam" || proc == "cua-driver" || title == "pikfly" || title == "pikfly overlay")) {
          continue;
        }
        return new IntPtr(Convert.ToInt64(w["hwnd"]));
      }
      return fg;
    }

    public static Dictionary<string, object> FocusWindow(long hwndVal, string titleFilter, string appFilter) {
      IntPtr target = hwndVal != 0 ? new IntPtr(hwndVal) : IntPtr.Zero;
      if (target == IntPtr.Zero) {
        var windows = ListWindows();
        foreach (var w in windows) {
          string t = ((string)w["title"]).ToLowerInvariant();
          string p = ((string)w["processName"]).ToLowerInvariant();
          if (!string.IsNullOrEmpty(titleFilter) && t.Contains(titleFilter.ToLowerInvariant())) {
            target = new IntPtr(Convert.ToInt64(w["hwnd"]));
            break;
          }
          if (!string.IsNullOrEmpty(appFilter) && (p.Contains(appFilter.ToLowerInvariant()) || t.Contains(appFilter.ToLowerInvariant()))) {
            target = new IntPtr(Convert.ToInt64(w["hwnd"]));
            break;
          }
        }
      }
      if (target == IntPtr.Zero || !IsWindow(target)) {
        throw new Exception("Target window not found.");
      }
      if (IsIconic(target)) {
        ShowWindow(target, SW_RESTORE);
      } else {
        ShowWindow(target, SW_SHOW);
      }
      IntPtr fg = GetForegroundWindow();
      uint fgPid = 0;
      uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
      uint tgtPid = 0;
      uint tgtTid = GetWindowThreadProcessId(target, out tgtPid);
      uint curTid = GetCurrentThreadId();
      bool attachedFg = false;
      bool attachedTgt = false;
      try {
        if (fgTid != 0 && fgTid != curTid) attachedFg = AttachThreadInput(curTid, fgTid, true);
        if (tgtTid != 0 && tgtTid != curTid && tgtTid != fgTid) attachedTgt = AttachThreadInput(curTid, tgtTid, true);
        BringWindowToTop(target);
        SetForegroundWindow(target);
      } finally {
        if (attachedTgt) AttachThreadInput(curTid, tgtTid, false);
        if (attachedFg) AttachThreadInput(curTid, fgTid, false);
      }
      Thread.Sleep(110);
      var info = DescribeWindow(target);
      if (info != null) info["active"] = (GetForegroundWindow() == target);
      return info;
    }

    static ImageCodecInfo GetJpegCodec() {
      foreach (var codec in ImageCodecInfo.GetImageEncoders()) {
        if (codec.MimeType == "image/jpeg") return codec;
      }
      return null;
    }

    static bool LooksAllBlack(Bitmap bmp) {
      int w = bmp.Width, h = bmp.Height;
      if (w < 8 || h < 8) return true;
      int[] xs = new int[] { w / 4, w / 2, (w * 3) / 4 };
      int[] ys = new int[] { h / 4, h / 2, (h * 3) / 4 };
      foreach (int x in xs) {
        foreach (int y in ys) {
          Color c = bmp.GetPixel(x, y);
          if (c.R != 0 || c.G != 0 || c.B != 0) return false;
        }
      }
      return true;
    }

    static void DrawCoordinateGrid(Bitmap bmp) {
      int w = bmp.Width;
      int h = bmp.Height;
      using (Graphics g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.None;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit;
        using (Pen darkPen = new Pen(Color.FromArgb(40, 0, 0, 0), 1f))
        using (Pen lightPen = new Pen(Color.FromArgb(46, 255, 255, 255), 1f))
        using (Brush bgBrush = new SolidBrush(Color.FromArgb(185, 10, 12, 18)))
        using (Brush txtBrush = new SolidBrush(Color.FromArgb(245, 255, 224, 102)))
        using (Font font = new Font("Consolas", 9f, FontStyle.Bold, GraphicsUnit.Pixel)) {
          for (int x = 100; x < w; x += 100) {
            g.DrawLine(darkPen, x - 1, 0, x - 1, h);
            g.DrawLine(lightPen, x, 0, x, h);
            string lbl = x.ToString();
            g.FillRectangle(bgBrush, x - 14, 1, 28, 12);
            g.DrawString(lbl, font, txtBrush, x - 13, 2);
            if (h > 40) {
              g.FillRectangle(bgBrush, x - 14, h - 13, 28, 12);
              g.DrawString(lbl, font, txtBrush, x - 13, h - 12);
            }
          }
          for (int y = 100; y < h; y += 100) {
            g.DrawLine(darkPen, 0, y - 1, w, y - 1);
            g.DrawLine(lightPen, 0, y, w, y);
            string lbl = y.ToString();
            g.FillRectangle(bgBrush, 1, y - 6, 26, 12);
            g.DrawString(lbl, font, txtBrush, 2, y - 5);
          }
        }
      }
    }

    public static Dictionary<string, object> CaptureScreen(string mode, long hwndVal, int monitorIndex, int maxWidth, int quality, string format, bool drawGrid, bool skipPikpam) {
      Rectangle capRect;
      Dictionary<string, object> targetInfo = null;
      Bitmap rawBmp = null;

      try {
        if (mode == "window" && hwndVal != 0) {
          IntPtr hwnd = new IntPtr(hwndVal);
          if (!IsWindow(hwnd) || !IsWindowVisible(hwnd)) {
            throw new Exception("Scoped window is closed or hidden.");
          }
          if (IsIconic(hwnd)) {
            ShowWindow(hwnd, SW_RESTORE);
            Thread.Sleep(90);
          }
          RECT rect;
          if (!TryGetBounds(hwnd, out rect)) {
            throw new Exception("Could not determine scoped window bounds.");
          }
          int rw = Math.Max(1, rect.Right - rect.Left);
          int rh = Math.Max(1, rect.Bottom - rect.Top);
          capRect = new Rectangle(rect.Left, rect.Top, rw, rh);
          targetInfo = DescribeWindow(hwnd);

          rawBmp = new Bitmap(rw, rh, PixelFormat.Format32bppArgb);
          bool printed = false;
          using (Graphics g = Graphics.FromImage(rawBmp)) {
            IntPtr hdc = g.GetHdc();
            try {
              printed = PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT);
            } finally {
              g.ReleaseHdc(hdc);
            }
          }
          if (!printed || LooksAllBlack(rawBmp)) {
            using (Graphics g2 = Graphics.FromImage(rawBmp)) {
              try {
                g2.CopyFromScreen(capRect.Location, Point.Empty, capRect.Size, CopyPixelOperation.SourceCopy);
              } catch (Exception ex) {
                if (ex.Message != null && ex.Message.IndexOf("handle is invalid", StringComparison.OrdinalIgnoreCase) >= 0) {
                  throw new Exception("Desktop screen capture requires an active, unlocked interactive Windows session.");
                }
                throw;
              }
            }
          }
        } else {
          var screens = Screen.AllScreens;
          if (screens.Length == 0) throw new Exception("No display screen available.");
          int idx = (monitorIndex >= 0 && monitorIndex < screens.Length) ? monitorIndex : 0;
          capRect = screens[idx].Bounds;
          rawBmp = new Bitmap(capRect.Width, capRect.Height, PixelFormat.Format32bppArgb);
          using (Graphics g = Graphics.FromImage(rawBmp)) {
            try {
              g.CopyFromScreen(capRect.Location, Point.Empty, capRect.Size, CopyPixelOperation.SourceCopy);
            } catch (Exception ex) {
              if (ex.Message != null && ex.Message.IndexOf("handle is invalid", StringComparison.OrdinalIgnoreCase) >= 0) {
                throw new Exception("Desktop screen capture requires an active, unlocked interactive Windows session.");
              }
              throw;
            }
          }
        }

        int outW = rawBmp.Width;
        int outH = rawBmp.Height;
        if (maxWidth > 0 && rawBmp.Width > maxWidth) {
          double ratio = (double)maxWidth / rawBmp.Width;
          outW = maxWidth;
          outH = Math.Max(1, (int)Math.Round(rawBmp.Height * ratio));
        }

        Bitmap encodedBmp = rawBmp;
        bool createdScaled = false;
        if (outW != rawBmp.Width || outH != rawBmp.Height) {
          encodedBmp = new Bitmap(outW, outH, PixelFormat.Format24bppRgb);
          createdScaled = true;
          using (Graphics gScale = Graphics.FromImage(encodedBmp)) {
            gScale.CompositingQuality = CompositingQuality.HighSpeed;
            gScale.InterpolationMode = InterpolationMode.Bilinear;
            gScale.PixelOffsetMode = PixelOffsetMode.Half;
            gScale.DrawImage(rawBmp, 0, 0, outW, outH);
          }
        }

        if (drawGrid) {
          if (!createdScaled) {
            encodedBmp = new Bitmap(rawBmp);
            createdScaled = true;
          }
          DrawCoordinateGrid(encodedBmp);
        }

        string b64;
        string mimeType;
        try {
          using (MemoryStream ms = new MemoryStream()) {
            if (format == "png") {
              encodedBmp.Save(ms, ImageFormat.Png);
              mimeType = "image/png";
            } else {
              ImageCodecInfo codec = GetJpegCodec();
              if (codec != null) {
                using (EncoderParameters eps = new EncoderParameters(1)) {
                  long q = Math.Max(25, Math.Min(95, quality));
                  eps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, q);
                  encodedBmp.Save(ms, codec, eps);
                }
                mimeType = "image/jpeg";
              } else {
                encodedBmp.Save(ms, ImageFormat.Png);
                mimeType = "image/png";
              }
            }
            b64 = Convert.ToBase64String(ms.ToArray());
          }
        } finally {
          if (createdScaled && encodedBmp != null) encodedBmp.Dispose();
        }

        IntPtr fg = skipPikpam ? FindBestTargetWindow(0, true) : GetForegroundWindow();
        var activeInfo = DescribeWindow(fg);

        return new Dictionary<string, object> {
          { "base64", b64 },
          { "mimeType", mimeType },
          { "width", outW },
          { "height", outH },
          { "captureWidth", capRect.Width },
          { "captureHeight", capRect.Height },
          { "originX", capRect.X },
          { "originY", capRect.Y },
          { "scaleX", (double)capRect.Width / Math.Max(1, outW) },
          { "scaleY", (double)capRect.Height / Math.Max(1, outH) },
          { "mode", mode == "window" ? "window" : "screen" },
          { "targetWindow", targetInfo },
          { "activeWindow", activeInfo },
          { "cursor", GetCursorState() },
          { "monitors", ListMonitors() }
        };
      } finally {
        if (rawBmp != null) rawBmp.Dispose();
      }
    }

    static bool IsRelevantControl(string typeName, string name, string autoId) {
      if (typeName == "Button" || typeName == "Edit" || typeName == "MenuItem" || typeName == "TabItem" ||
          typeName == "ListItem" || typeName == "TreeItem" || typeName == "CheckBox" || typeName == "RadioButton" ||
          typeName == "ComboBox" || typeName == "Hyperlink" || typeName == "Document" || typeName == "ToolBar" ||
          typeName == "Window" || typeName == "MenuBar" || typeName == "Slider") {
        return true;
      }
      if ((typeName == "Text" || typeName == "Pane" || typeName == "Group" || typeName == "Custom") &&
          (!string.IsNullOrWhiteSpace(name) || !string.IsNullOrWhiteSpace(autoId))) {
        return true;
      }
      return false;
    }

    static void WalkUiTree(
      AutomationElement node,
      TreeWalker walker,
      int depth,
      int maxDepth,
      int maxNodes,
      long deadlineTicks,
      string searchLower,
      List<Dictionary<string, object>> results
    ) {
      if (node == null || results.Count >= maxNodes || DateTime.UtcNow.Ticks > deadlineTicks) return;

      try {
        var cur = node.Current;
        if (!cur.IsOffscreen) {
          string typeName = cur.ControlType != null ? cur.ControlType.ProgrammaticName.Replace("ControlType.", "") : "Unknown";
          string name = (cur.Name ?? "").Trim();
          string autoId = (cur.AutomationId ?? "").Trim();
          System.Windows.Rect rect = cur.BoundingRectangle;
          bool hasBounds = !rect.IsEmpty && rect.Width > 0 && rect.Height > 0 && !double.IsInfinity(rect.Width) && !double.IsInfinity(rect.Height);

          if (hasBounds && IsRelevantControl(typeName, name, autoId)) {
            bool matchesSearch = string.IsNullOrEmpty(searchLower) ||
              name.ToLowerInvariant().Contains(searchLower) ||
              autoId.ToLowerInvariant().Contains(searchLower) ||
              typeName.ToLowerInvariant().Contains(searchLower);

            if (matchesSearch) {
              string valueStr = null;
              if (cur.IsPassword) {
                valueStr = "[REDACTED]";
              } else {
                try {
                  object vp;
                  if (node.TryGetCurrentPattern(ValuePattern.Pattern, out vp)) {
                    var valPat = vp as ValuePattern;
                    if (valPat != null && valPat.Current.Value != null) {
                      string raw = valPat.Current.Value;
                      valueStr = raw.Length > 160 ? raw.Substring(0, 160) : raw;
                    }
                  }
                } catch { }
              }

              int bx = (int)Math.Round(rect.X);
              int by = (int)Math.Round(rect.Y);
              int bw = (int)Math.Round(rect.Width);
              int bh = (int)Math.Round(rect.Height);
              var entry = new Dictionary<string, object> {
                { "index", results.Count },
                { "controlType", typeName },
                { "name", name.Length > 140 ? name.Substring(0, 140) : name },
                { "automationId", autoId },
                { "enabled", cur.IsEnabled },
                { "bounds", new Dictionary<string, object> { { "x", bx }, { "y", by }, { "width", bw }, { "height", bh } } },
                { "center", new Dictionary<string, object> { { "x", bx + bw / 2 }, { "y", by + bh / 2 } } }
              };
              if (valueStr != null) entry["value"] = valueStr;
              results.Add(entry);
            }
          }
        }
      } catch { }

      if (depth >= maxDepth || results.Count >= maxNodes || DateTime.UtcNow.Ticks > deadlineTicks) return;

      AutomationElement child = null;
      try { child = walker.GetFirstChild(node); } catch { child = null; }
      while (child != null && results.Count < maxNodes && DateTime.UtcNow.Ticks <= deadlineTicks) {
        WalkUiTree(child, walker, depth + 1, maxDepth, maxNodes, deadlineTicks, searchLower, results);
        try { child = walker.GetNextSibling(child); } catch { child = null; }
      }
    }

    public static Dictionary<string, object> GetUiTree(long hwndVal, string search, int maxDepth, int maxNodes, int budgetMs, bool skipPikpam) {
      IntPtr target = FindBestTargetWindow(hwndVal, skipPikpam);
      if (target == IntPtr.Zero || !IsWindow(target)) {
        throw new Exception("No target window for UI tree inspection.");
      }
      AutomationElement root = AutomationElement.FromHandle(target);
      if (root == null) throw new Exception("Could not attach UI Automation to target window.");

      int depthCap = Math.Max(1, Math.Min(10, maxDepth > 0 ? maxDepth : 6));
      int nodeCap = Math.Max(10, Math.Min(300, maxNodes > 0 ? maxNodes : 120));
      long ticks = DateTime.UtcNow.Ticks + TimeSpan.FromMilliseconds(Math.Max(200, Math.Min(2500, budgetMs > 0 ? budgetMs : 800))).Ticks;
      string searchLower = (search ?? "").Trim().ToLowerInvariant();

      var list = new List<Dictionary<string, object>>();
      WalkUiTree(root, TreeWalker.ControlViewWalker, 0, depthCap, nodeCap, ticks, searchLower, list);

      return new Dictionary<string, object> {
        { "window", DescribeWindow(target) },
        { "count", list.Count },
        { "truncated", list.Count >= nodeCap || DateTime.UtcNow.Ticks > ticks },
        { "elements", list }
      };
    }

    static int NormalizeX(int x) {
      int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
      int vw = Math.Max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
      return (int)Math.Round(((double)(x - vx) * 65535.0) / Math.Max(1, vw - 1));
    }

    static int NormalizeY(int y) {
      int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
      int vh = Math.Max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
      return (int)Math.Round(((double)(y - vy) * 65535.0) / Math.Max(1, vh - 1));
    }

    static void SendMouseMove(int x, int y) {
      INPUT[] inputs = new INPUT[1];
      inputs[0].type = INPUT_MOUSE;
      inputs[0].u.mi = new MOUSEINPUT {
        dx = NormalizeX(x),
        dy = NormalizeY(y),
        mouseData = 0,
        dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        time = 0,
        dwExtraInfo = IntPtr.Zero
      };
      SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    static void SendMouseButton(uint flags, int mouseData) {
      INPUT[] inputs = new INPUT[1];
      inputs[0].type = INPUT_MOUSE;
      inputs[0].u.mi = new MOUSEINPUT {
        dx = 0,
        dy = 0,
        mouseData = unchecked((uint)mouseData),
        dwFlags = flags,
        time = 0,
        dwExtraInfo = IntPtr.Zero
      };
      SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static bool SmoothMoveMouse(int targetX, int targetY, int durationMs) {
      POINT start;
      GetCursorPos(out start);
      int dx = targetX - start.X;
      int dy = targetY - start.Y;
      double dist = Math.Sqrt((double)dx * dx + (double)dy * dy);
      if (durationMs <= 0 || dist < 10.0) {
        SendMouseMove(targetX, targetY);
        return true;
      }
      double ms = Math.Max(180.0, Math.Min(440.0, 140.0 + dist * 0.24));
      double midX = (start.X + targetX) * 0.5;
      double midY = (start.Y + targetY) * 0.5;
      double invLen = dist > 0.001 ? 1.0 / dist : 0.0;
      double arcSign = ((targetX + targetY) % 2 == 0) ? 1.0 : -1.0;
      double arc = arcSign * Math.Min(28.0, dist * 0.06);
      double ctrlX = midX + (-dy * invLen) * arc;
      double ctrlY = midY + (dx * invLen) * arc;

      int prevPlacedX = start.X;
      int prevPlacedY = start.Y;
      int lastPlacedX = start.X;
      int lastPlacedY = start.Y;
      int stepCount = 0;
      var sw = Stopwatch.StartNew();
      timeBeginPeriod(1);
      try {
        while (true) {
          double elapsed = sw.Elapsed.TotalMilliseconds;
          double u = Math.Min(1.0, elapsed / ms);
          if (stepCount >= 3) {
            POINT actual;
            GetCursorPos(out actual);
            double devLast = Math.Sqrt(Math.Pow(actual.X - lastPlacedX, 2) + Math.Pow(actual.Y - lastPlacedY, 2));
            double devPrev = Math.Sqrt(Math.Pow(actual.X - prevPlacedX, 2) + Math.Pow(actual.Y - prevPlacedY, 2));
            if (Math.Min(devLast, devPrev) > 110.0) {
              return false;
            }
          }
          // Quintic smootherstep along a slight quadratic Bezier arc (~120Hz).
          double e = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
          double oneMinusE = 1.0 - e;
          int nx = (int)Math.Round(oneMinusE * oneMinusE * start.X + 2.0 * oneMinusE * e * ctrlX + e * e * targetX);
          int ny = (int)Math.Round(oneMinusE * oneMinusE * start.Y + 2.0 * oneMinusE * e * ctrlY + e * e * targetY);
          SetCursorPos(nx, ny);
          SendMouseMove(nx, ny);
          prevPlacedX = lastPlacedX;
          prevPlacedY = lastPlacedY;
          lastPlacedX = nx;
          lastPlacedY = ny;
          stepCount++;
          if (u >= 1.0) break;
          Thread.Sleep(8);
        }
      } finally {
        timeEndPeriod(1);
      }
      SetCursorPos(targetX, targetY);
      SendMouseMove(targetX, targetY);
      return true;
    }

    public static bool MouseMove(int x, int y, bool smooth) {
      if (smooth) return SmoothMoveMouse(x, y, 220);
      SetCursorPos(x, y);
      SendMouseMove(x, y);
      return true;
    }

    public static bool MouseClick(int x, int y, int button, bool doubleClick, bool smooth) {
      if (smooth) {
        if (!SmoothMoveMouse(x, y, 220)) return false;
      } else {
        SetCursorPos(x, y);
        SendMouseMove(x, y);
      }
      SetCursorPos(x, y);
      SendMouseMove(x, y);
      Thread.Sleep(28);
      uint downFlag = MOUSEEVENTF_LEFTDOWN;
      uint upFlag = MOUSEEVENTF_LEFTUP;
      if (button == 2) { downFlag = MOUSEEVENTF_MIDDLEDOWN; upFlag = MOUSEEVENTF_MIDDLEUP; }
      else if (button == 3) { downFlag = MOUSEEVENTF_RIGHTDOWN; upFlag = MOUSEEVENTF_RIGHTUP; }
      int reps = doubleClick ? 2 : 1;
      for (int i = 0; i < reps; i++) {
        SendMouseButton(downFlag, 0);
        Thread.Sleep(35);
        SendMouseButton(upFlag, 0);
        if (i < reps - 1) Thread.Sleep(55);
      }
      return true;
    }

    public static bool MouseDrag(int x, int y, int endX, int endY, bool smooth) {
      if (smooth) {
        if (!SmoothMoveMouse(x, y, 220)) return false;
      } else {
        SendMouseMove(x, y);
      }
      Thread.Sleep(25);
      SendMouseButton(MOUSEEVENTF_LEFTDOWN, 0);
      double dist = Math.Sqrt(Math.Pow(endX - x, 2) + Math.Pow(endY - y, 2));
      double ms = smooth ? Math.Max(160.0, Math.Min(360.0, 120.0 + dist * 0.22)) : 120.0;
      int lastX = x, lastY = y;
      bool checkedOnce = false;
      var sw = Stopwatch.StartNew();
      timeBeginPeriod(1);
      try {
        while (true) {
          double u = Math.Min(1.0, sw.Elapsed.TotalMilliseconds / ms);
          if (smooth && checkedOnce) {
            POINT actual;
            GetCursorPos(out actual);
            if (Math.Sqrt(Math.Pow(actual.X - lastX, 2) + Math.Pow(actual.Y - lastY, 2)) > 48.0) {
              SendMouseButton(MOUSEEVENTF_LEFTUP, 0);
              return false;
            }
          }
          double e = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
          int ix = x + (int)Math.Round((endX - x) * e);
          int iy = y + (int)Math.Round((endY - y) * e);
          SendMouseMove(ix, iy);
          lastX = ix; lastY = iy;
          checkedOnce = true;
          if (u >= 1.0) break;
          Thread.Sleep(8);
        }
      } finally {
        timeEndPeriod(1);
      }
      SendMouseButton(MOUSEEVENTF_LEFTUP, 0);
      return true;
    }

    public static bool MouseScroll(int x, int y, int delta, int deltaX, bool smooth) {
      if (smooth) {
        if (!SmoothMoveMouse(x, y, 200)) return false;
      } else {
        SendMouseMove(x, y);
      }
      Thread.Sleep(25);
      // Unified convention: positive delta = scroll down (Win32 negative WHEEL_DELTA), negative = scroll up.
      int steps = Math.Min(30, Math.Abs(delta));
      int stepsX = Math.Min(30, Math.Abs(deltaX));
      if (steps == 0 && stepsX == 0) return true;
      int stepV = delta > 0 ? -120 : 120;
      int stepH = deltaX > 0 ? 120 : -120;
      timeBeginPeriod(1);
      try {
        for (int i = 0; i < steps; i++) {
          if (smooth && i > 0) {
            POINT actual;
            GetCursorPos(out actual);
            double dev = Math.Sqrt(Math.Pow(actual.X - x, 2) + Math.Pow(actual.Y - y, 2));
            if (dev > 42.0) return false;
          }
          SendMouseButton(MOUSEEVENTF_WHEEL, stepV);
          if (i + 1 < steps) {
            // Momentum-style cadence: notches fire quickly, then settle out,
            // so the page glides instead of stepping at a constant rate.
            double p = steps > 1 ? i / (double)(steps - 1) : 1.0;
            Thread.Sleep(smooth ? (int)Math.Round(10.0 + 20.0 * p) : 22);
          }
        }
        for (int j = 0; j < stepsX; j++) {
          if (smooth && (j > 0 || steps > 0)) {
            POINT actual;
            GetCursorPos(out actual);
            double dev = Math.Sqrt(Math.Pow(actual.X - x, 2) + Math.Pow(actual.Y - y, 2));
            if (dev > 42.0) return false;
          }
          SendMouseButton(MOUSEEVENTF_HWHEEL, stepH);
          if (j + 1 < stepsX) {
            double p = stepsX > 1 ? j / (double)(stepsX - 1) : 1.0;
            Thread.Sleep(smooth ? (int)Math.Round(10.0 + 20.0 * p) : 22);
          }
        }
      } finally {
        timeEndPeriod(1);
      }
      return true;
    }

    static bool IsExtendedVk(ushort vk) {
      return vk == 0x21 || vk == 0x22 || vk == 0x23 || vk == 0x24 ||
             vk == 0x25 || vk == 0x26 || vk == 0x27 || vk == 0x28 ||
             vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C ||
             vk == 0xA3 || vk == 0xA5;
    }

    static ushort ResolveVk(string token) {
      string k = (token ?? "").Trim().ToLowerInvariant();
      if (k.Length == 1) {
        char c = k[0];
        if (c >= 'a' && c <= 'z') return (ushort)(0x41 + (c - 'a'));
        if (c >= '0' && c <= '9') return (ushort)(0x30 + (c - '0'));
        if (c == ' ') return 0x20;
        if (c == '-') return 0xBD;
        if (c == '=') return 0xBB;
        if (c == '[') return 0xDB;
        if (c == ']') return 0xDD;
        if (c == ';') return 0xBA;
        if (c == '\'') return 0xDE;
        if (c == ',') return 0xBC;
        if (c == '.') return 0xBE;
        if (c == '/') return 0xBF;
        if (c == '\\') return 0xDC;
      }
      switch (k) {
        case "ctrl": case "control": return 0x11;
        case "shift": return 0x10;
        case "alt": case "menu": return 0x12;
        case "win": case "meta": case "super": case "cmd": return 0x5B;
        case "enter": case "return": return 0x0D;
        case "esc": case "escape": return 0x1B;
        case "tab": return 0x09;
        case "backspace": case "back": return 0x08;
        case "delete": case "del": return 0x2E;
        case "insert": case "ins": return 0x2D;
        case "space": return 0x20;
        case "home": return 0x24;
        case "end": return 0x23;
        case "pageup": case "page_up": case "pgup": return 0x21;
        case "pagedown": case "page_down": case "pgdn": return 0x22;
        case "left": case "arrowleft": return 0x25;
        case "up": case "arrowup": return 0x26;
        case "right": case "arrowright": return 0x27;
        case "down": case "arrowdown": return 0x28;
        case "f1": return 0x70; case "f2": return 0x71; case "f3": return 0x72; case "f4": return 0x73;
        case "f5": return 0x74; case "f6": return 0x75; case "f7": return 0x76; case "f8": return 0x77;
        case "f9": return 0x78; case "f10": return 0x79; case "f11": return 0x7A; case "f12": return 0x7B;
        case "capslock": return 0x14;
        case "printscreen": case "prtsc": return 0x2C;
        default: return 0;
      }
    }

    static INPUT VkInput(ushort vk, bool keyUp) {
      return new INPUT {
        type = INPUT_KEYBOARD,
        u = new InputUnion {
          ki = new KEYBDINPUT {
            wVk = vk,
            wScan = 0,
            dwFlags = (keyUp ? KEYEVENTF_KEYUP : 0) | (IsExtendedVk(vk) ? KEYEVENTF_EXTENDEDKEY : 0),
            time = 0,
            dwExtraInfo = IntPtr.Zero
          }
        }
      };
    }

    static void TapVk(ushort vk) {
      INPUT[] pair = new INPUT[2];
      pair[0] = VkInput(vk, false);
      pair[1] = VkInput(vk, true);
      SendInput(2, pair, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void SendKeyCombo(string combo) {
      if (string.IsNullOrWhiteSpace(combo)) throw new Exception("Key combination is required.");
      string[] parts = combo.Split(new char[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
      var vks = new List<ushort>();
      foreach (string part in parts) {
        ushort vk = ResolveVk(part);
        if (vk == 0) throw new Exception("Unsupported key token: " + part);
        vks.Add(vk);
      }
      INPUT[] downs = new INPUT[vks.Count];
      INPUT[] ups = new INPUT[vks.Count];
      for (int i = 0; i < vks.Count; i++) {
        downs[i] = VkInput(vks[i], false);
        ups[vks.Count - 1 - i] = VkInput(vks[i], true);
      }
      // Hold the chord briefly so apps and games register the combination;
      // an instantaneous down+up is often swallowed.
      SendInput((uint)downs.Length, downs, Marshal.SizeOf(typeof(INPUT)));
      Thread.Sleep(18);
      SendInput((uint)ups.Length, ups, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TypeUnicodeText(string text) {
      if (string.IsNullOrEmpty(text)) return;
      // Visible, human-like typing: every character is its own SendInput with
      // a short pause, so the user actually watches the text appear. The pause
      // is budgeted: ~12 ms/char for short text, compressed for long text so a
      // pasted paragraph never takes several seconds (total overhead <= ~1.5 s).
      double budgetMs = Math.Min(1500.0, text.Length * 12.0);
      double baseDelay = text.Length > 0 ? budgetMs / text.Length : 0.0;
      Random rng = new Random();
      timeBeginPeriod(1);
      try {
        for (int i = 0; i < text.Length; i++) {
          char ch = text[i];
          if (ch == '\r') continue;
          int delay = (int)Math.Round(baseDelay * (0.7 + rng.NextDouble() * 0.6));
          if (ch == '\n') {
            TapVk(0x0D);
            Thread.Sleep(delay + 30);
            continue;
          }
          if (ch == '\t') {
            TapVk(0x09);
            Thread.Sleep(delay + 15);
            continue;
          }
          // Keep surrogate pairs (emoji, rare scripts) in one event pair.
          int units = (char.IsHighSurrogate(ch) && i + 1 < text.Length && char.IsLowSurrogate(text[i + 1])) ? 2 : 1;
          INPUT[] pair = new INPUT[units * 2];
          for (int u = 0; u < units; u++) {
            char c = text[i + u];
            pair[u * 2] = new INPUT {
              type = INPUT_KEYBOARD,
              u = new InputUnion {
                ki = new KEYBDINPUT { wVk = 0, wScan = (ushort)c, dwFlags = KEYEVENTF_UNICODE, time = 0, dwExtraInfo = IntPtr.Zero }
              }
            };
            pair[u * 2 + 1] = new INPUT {
              type = INPUT_KEYBOARD,
              u = new InputUnion {
                ki = new KEYBDINPUT { wVk = 0, wScan = (ushort)c, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time = 0, dwExtraInfo = IntPtr.Zero }
              }
            };
          }
          SendInput((uint)pair.Length, pair, Marshal.SizeOf(typeof(INPUT)));
          i += units - 1;
          // Slightly longer beats after spaces and sentence punctuation.
          if (ch == ' ') delay += rng.Next(4, 14);
          else if (ch == '.' || ch == ',' || ch == ';' || ch == ':' || ch == '?' || ch == '!') delay += rng.Next(14, 34);
          if (delay > 0) Thread.Sleep(delay);
        }
      } finally {
        timeEndPeriod(1);
      }
    }

    static AutomationElement FindElementNode(AutomationElement root, string idLow, string nameLow, string typeLow, int maxDepth, long deadlineTicks) {
      if (root == null || DateTime.UtcNow.Ticks > deadlineTicks) return null;
      var queue = new Queue<Tuple<AutomationElement, int>>();
      queue.Enqueue(Tuple.Create(root, 0));
      AutomationElement partialMatch = null;
      int visited = 0;
      while (queue.Count > 0 && visited < 260 && DateTime.UtcNow.Ticks <= deadlineTicks) {
        var pair = queue.Dequeue();
        var node = pair.Item1;
        int depth = pair.Item2;
        visited++;
        try {
          var cur = node.Current;
          if (!cur.IsOffscreen) {
            string elType = (cur.ControlType != null ? cur.ControlType.ProgrammaticName.Replace("ControlType.", "") : "").ToLowerInvariant();
            string elId = (cur.AutomationId ?? "").Trim().ToLowerInvariant();
            string elName = (cur.Name ?? "").Trim().ToLowerInvariant();
            bool typeOk = string.IsNullOrEmpty(typeLow) || elType == typeLow;
            bool idOk = string.IsNullOrEmpty(idLow) || elId == idLow;
            if (typeOk && idOk && !string.IsNullOrEmpty(nameLow)) {
              if (elName == nameLow) return node;
              if (partialMatch == null && elName.Contains(nameLow)) partialMatch = node;
            } else if (typeOk && idOk && string.IsNullOrEmpty(nameLow) && !string.IsNullOrEmpty(idLow)) {
              return node;
            }
          }
        } catch { }
        if (depth >= maxDepth) continue;
        AutomationElement child = null;
        try { child = TreeWalker.ControlViewWalker.GetFirstChild(node); } catch { child = null; }
        while (child != null && visited < 260 && DateTime.UtcNow.Ticks <= deadlineTicks) {
          queue.Enqueue(Tuple.Create(child, depth + 1));
          try { child = TreeWalker.ControlViewWalker.GetNextSibling(child); } catch { child = null; }
        }
      }
      return partialMatch;
    }

    public static Dictionary<string, object> ClickElement(long hwndVal, string automationId, string name, string controlType, int index, bool preferInvoke, bool smooth) {
      IntPtr target = FindBestTargetWindow(hwndVal, true);
      if (target == IntPtr.Zero || !IsWindow(target)) throw new Exception("No target window for click_element.");

      string idLow = (automationId ?? "").Trim().ToLowerInvariant();
      string nameLow = (name ?? "").Trim().ToLowerInvariant();
      string typeLow = (controlType ?? "").Trim().ToLowerInvariant();

      // When preferInvoke is true (Background mode), try native UI Automation Invoke/Selection/Toggle first.
      if (preferInvoke) {
        IntPtr[] rootsToTry = new IntPtr[] { target, FindWindow("Shell_TrayWnd", null) };
        foreach (IntPtr rh in rootsToTry) {
          if (rh == IntPtr.Zero || !IsWindow(rh)) continue;
          try {
            AutomationElement root = AutomationElement.FromHandle(rh);
            long deadline = DateTime.UtcNow.Ticks + TimeSpan.FromMilliseconds(900).Ticks;
            AutomationElement found = FindElementNode(root, idLow, nameLow, typeLow, 7, deadline);
            if (found != null) {
              System.Windows.Rect br = found.Current.BoundingRectangle;
              int fx = !br.IsEmpty ? (int)Math.Round(br.X + br.Width / 2.0) : 0;
              int fy = !br.IsEmpty ? (int)Math.Round(br.Y + br.Height / 2.0) : 0;
              object pat;
              bool invoked = false;
              if (found.TryGetCurrentPattern(InvokePattern.Pattern, out pat)) {
                ((InvokePattern)pat).Invoke();
                invoked = true;
              } else if (found.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat)) {
                ((SelectionItemPattern)pat).Select();
                invoked = true;
              } else if (found.TryGetCurrentPattern(TogglePattern.Pattern, out pat)) {
                ((TogglePattern)pat).Toggle();
                invoked = true;
              }
              if (invoked) {
                return new Dictionary<string, object> {
                  { "clicked", new Dictionary<string, object> { { "name", found.Current.Name ?? name }, { "invoked", true } } },
                  { "x", fx },
                  { "y", fy },
                  { "abortedByUser", false },
                  { "cursor", GetCursorState() }
                };
              }
            }
          } catch { }
        }
      }

      IntPtr[] searchWindows = new IntPtr[] { target, FindWindow("Shell_TrayWnd", null) };
      IntPtr matchedWindow = IntPtr.Zero;
      Dictionary<string, object> chosen = null;

      foreach (IntPtr sw in searchWindows) {
        if (sw == IntPtr.Zero || !IsWindow(sw)) continue;
        try {
          var tree = GetUiTree(sw.ToInt64(), "", 7, 220, 1000, false);
          var elements = (List<Dictionary<string, object>>)tree["elements"];
          var matches = new List<Dictionary<string, object>>();
          foreach (var el in elements) {
            string elId = ((string)el["automationId"]).ToLowerInvariant();
            string elName = ((string)el["name"]).ToLowerInvariant();
            string elType = ((string)el["controlType"]).ToLowerInvariant();
            if (!string.IsNullOrEmpty(typeLow) && elType != typeLow) continue;
            if (!string.IsNullOrEmpty(idLow) && elId != idLow) continue;
            if (!string.IsNullOrEmpty(nameLow) && elName != nameLow && !elName.Contains(nameLow)) continue;
            matches.Add(el);
          }
          if (matches.Count > 0) {
            int pick = Math.Max(0, Math.Min(matches.Count - 1, index));
            chosen = matches[pick];
            matchedWindow = sw;
            break;
          }
        } catch { }
      }

      if (chosen == null) {
        throw new Exception("UI element not found matching criteria.");
      }
      var center = (Dictionary<string, object>)chosen["center"];
      int cx = (int)center["x"];
      int cy = (int)center["y"];

      if (matchedWindow != IntPtr.Zero && matchedWindow != FindWindow("Shell_TrayWnd", null)) {
        FocusWindow(matchedWindow.ToInt64(), null, null);
      }
      bool ok = MouseClick(cx, cy, 1, false, smooth);

      return new Dictionary<string, object> {
        { "clicked", chosen },
        { "x", cx },
        { "y", cy },
        { "abortedByUser", !ok },
        { "cursor", GetCursorState() }
      };
    }

    public static Dictionary<string, object> OpenUrl(string url) {
      string clean = (url ?? "").Trim();
      if (!(clean.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || clean.StartsWith("http://", StringComparison.OrdinalIgnoreCase))) {
        throw new Exception("URL must start with http:// or https://");
      }
      if (clean.IndexOfAny(new char[] { '"', '\r', '\n', '`', '|' }) >= 0) {
        throw new Exception("Unsafe characters in URL.");
      }
      var psi = new ProcessStartInfo {
        FileName = clean,
        UseShellExecute = true
      };
      Process.Start(psi);
      return new Dictionary<string, object> {
        { "openedUrl", clean }
      };
    }

    public static void EnsureNonPikpamFocus() {
      IntPtr fg = GetForegroundWindow();
      if (IsPikpamOrOverlayWindow(fg)) {
        IntPtr target = FindBestTargetWindow(0, true);
        if (target != IntPtr.Zero && target != fg) {
          try { FocusWindow(target.ToInt64(), null, null); } catch { }
        }
      }
    }

    public static Dictionary<string, object> LaunchApp(string app) {
      string clean = (app ?? "").Trim();
      if (string.IsNullOrEmpty(clean)) throw new Exception("Application name is required.");
      if (clean.IndexOfAny(new char[] { '&', '|', ';', '`', '$', '>', '<', '\r', '\n' }) >= 0) {
        throw new Exception("Unsafe characters in application name.");
      }
      string key = clean.ToLowerInvariant();
      string target = clean;
      if (key == "browser" || key == "chrome") target = "chrome";
      else if (key == "edge" || key == "msedge") target = "msedge";
      else if (key == "files" || key == "explorer") target = "explorer.exe";
      else if (key == "terminal" || key == "wt") target = "cmd.exe";
      else if (key == "calculator" || key == "calc") target = "calc.exe";
      else if (key == "notepad") target = "notepad.exe";
      else if (key == "settings") target = "ms-settings:";

      var psi = new ProcessStartInfo {
        FileName = target,
        UseShellExecute = true
      };
      var proc = Process.Start(psi);
      return new Dictionary<string, object> {
        { "launched", target },
        { "pid", proc != null ? proc.Id : 0 }
      };
    }
  }
}
'@

$null = Add-Type -TypeDefinition $csharpSource -ReferencedAssemblies @('System.Drawing', 'System.Windows.Forms', 'WindowsBase', 'UIAutomationClient', 'UIAutomationTypes')
[GituHostDesktop.NativeHelper]::InitDpi()

function Write-Response($id, $ok, $data, $err) {
  $payload = [ordered]@{ id = $id; ok = [bool]$ok }
  if ($ok) { $payload['data'] = $data }
  else { $payload['error'] = [string]$err }
  $json = ($payload | ConvertTo-Json -Compress -Depth 10)
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

$running = $true
while ($running) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $trimmed = $line.Trim()
  if ($trimmed.Length -eq 0) { continue }

  $reqId = ''
  try {
    $req = $trimmed | ConvertFrom-Json
    $reqId = [string]$req.id
    $cmd = [string]$req.cmd
    $p = $req.params

    if ($cmd -ne 'cursor') {
      [GituHostDesktop.NativeHelper]::KeepAwake()
    }

    switch ($cmd) {
      'ping' {
        Write-Response $reqId $true ([ordered]@{
          ready = $true
          monitors = [GituHostDesktop.NativeHelper]::ListMonitors()
          cursor = [GituHostDesktop.NativeHelper]::GetCursorState()
        }) $null
      }
      'cursor' {
        Write-Response $reqId $true ([ordered]@{
          cursor = [GituHostDesktop.NativeHelper]::GetCursorState()
          activeWindow = [GituHostDesktop.NativeHelper]::GetForegroundWindowInfo()
        }) $null
      }
      'windows' {
        Write-Response $reqId $true ([ordered]@{
          windows = [GituHostDesktop.NativeHelper]::ListWindows()
          monitors = [GituHostDesktop.NativeHelper]::ListMonitors()
        }) $null
      }
      'focus_window' {
        $hwnd = if ($p -and $null -ne $p.hwnd) { [int64]$p.hwnd } else { 0 }
        $title = if ($p -and $p.title) { [string]$p.title } else { '' }
        $appName = if ($p -and $p.app) { [string]$p.app } else { '' }
        $win = [GituHostDesktop.NativeHelper]::FocusWindow($hwnd, $title, $appName)
        Write-Response $reqId $true ([ordered]@{
          window = $win
          cursor = [GituHostDesktop.NativeHelper]::GetCursorState()
        }) $null
      }
      'capture' {
        $mode = if ($p -and $p.mode) { [string]$p.mode } else { 'screen' }
        $hwnd = if ($p -and $null -ne $p.hwnd) { [int64]$p.hwnd } else { 0 }
        $monIdx = if ($p -and $null -ne $p.monitorIndex) { [int]$p.monitorIndex } else { 0 }
        $maxW = if ($p -and $null -ne $p.maxWidth) { [int]$p.maxWidth } else { 1280 }
        $qual = if ($p -and $null -ne $p.quality) { [int]$p.quality } else { 72 }
        $fmt = if ($p -and $p.format) { [string]$p.format } else { 'jpeg' }
        $drawGrid = if ($p -and $null -ne $p.drawGrid) { [bool]$p.drawGrid } else { $false }
        $skipPikpam = if ($p -and $null -ne $p.skipPikpam) { [bool]$p.skipPikpam } else { $false }
        $shot = [GituHostDesktop.NativeHelper]::CaptureScreen($mode, $hwnd, $monIdx, $maxW, $qual, $fmt, $drawGrid, $skipPikpam)
        Write-Response $reqId $true $shot $null
      }
      'ui_tree' {
        $hwnd = if ($p -and $null -ne $p.hwnd) { [int64]$p.hwnd } else { 0 }
        $search = if ($p -and $p.search) { [string]$p.search } else { '' }
        $maxDepth = if ($p -and $null -ne $p.maxDepth) { [int]$p.maxDepth } else { 6 }
        $maxNodes = if ($p -and $null -ne $p.maxNodes) { [int]$p.maxNodes } else { 120 }
        $budgetMs = if ($p -and $null -ne $p.budgetMs) { [int]$p.budgetMs } else { 800 }
        $skipPikpam = if ($p -and $null -ne $p.skipPikpam) { [bool]$p.skipPikpam } else { $false }
        $tree = [GituHostDesktop.NativeHelper]::GetUiTree($hwnd, $search, $maxDepth, $maxNodes, $budgetMs, $skipPikpam)
        Write-Response $reqId $true $tree $null
      }
      'click_element' {
        $hwnd = if ($p -and $null -ne $p.hwnd) { [int64]$p.hwnd } else { 0 }
        $autoId = if ($p -and $p.automationId) { [string]$p.automationId } else { '' }
        $name = if ($p -and $p.name) { [string]$p.name } else { '' }
        $cType = if ($p -and $p.controlType) { [string]$p.controlType } else { '' }
        $idx = if ($p -and $null -ne $p.index) { [int]$p.index } else { 0 }
        $inv = if ($p -and $null -ne $p.preferInvoke) { [bool]$p.preferInvoke } else { $false }
        $smooth = if ($p -and $null -ne $p.smooth) { [bool]$p.smooth } else { $true }
        $res = [GituHostDesktop.NativeHelper]::ClickElement($hwnd, $autoId, $name, $cType, $idx, $inv, $smooth)
        Write-Response $reqId $true $res $null
      }
      'input' {
        $act = if ($p -and $p.action) { [string]$p.action } else { '' }
        $smooth = if ($p -and $null -ne $p.smooth) { [bool]$p.smooth } else { $true }
        $aborted = $false
        $launched = $null
        switch ($act) {
          'move' {
            $ok = [GituHostDesktop.NativeHelper]::MouseMove([int]$p.x, [int]$p.y, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'click' {
            $btn = if ($null -ne $p.button) { [int]$p.button } else { 1 }
            $ok = [GituHostDesktop.NativeHelper]::MouseClick([int]$p.x, [int]$p.y, $btn, $false, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'double_click' {
            $btn = if ($null -ne $p.button) { [int]$p.button } else { 1 }
            $ok = [GituHostDesktop.NativeHelper]::MouseClick([int]$p.x, [int]$p.y, $btn, $true, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'right_click' {
            $ok = [GituHostDesktop.NativeHelper]::MouseClick([int]$p.x, [int]$p.y, 3, $false, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'drag' {
            $ok = [GituHostDesktop.NativeHelper]::MouseDrag([int]$p.x, [int]$p.y, [int]$p.endX, [int]$p.endY, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'scroll' {
            $dy = if ($null -ne $p.delta) { [int]$p.delta } else { 0 }
            $dx = if ($null -ne $p.deltaX) { [int]$p.deltaX } else { 0 }
            $ok = [GituHostDesktop.NativeHelper]::MouseScroll([int]$p.x, [int]$p.y, $dy, $dx, $smooth)
            if (-not $ok) { $aborted = $true }
          }
          'type' {
            if ($p -and $p.skipPikpam) { [GituHostDesktop.NativeHelper]::EnsureNonPikpamFocus() }
            [GituHostDesktop.NativeHelper]::TypeUnicodeText([string]$p.text)
          }
          'key' {
            if ($p -and $p.skipPikpam) { [GituHostDesktop.NativeHelper]::EnsureNonPikpamFocus() }
            [GituHostDesktop.NativeHelper]::SendKeyCombo([string]$p.key)
          }
          'launch' {
            $launched = [GituHostDesktop.NativeHelper]::LaunchApp([string]$p.app)
          }
          'open_url' {
            $launched = [GituHostDesktop.NativeHelper]::OpenUrl([string]$p.url)
          }
          default {
            throw "Unsupported input action: $act"
          }
        }
        $resp = [ordered]@{ cursor = [GituHostDesktop.NativeHelper]::GetCursorState() }
        if ($aborted) { $resp['abortedByUser'] = $true }
        if ($null -ne $launched) { $resp['launched'] = $launched }
        Write-Response $reqId $true $resp $null
      }
      'shutdown' {
        $running = $false
        Write-Response $reqId $true ([ordered]@{ stopped = $true }) $null
      }
      default {
        Write-Response $reqId $false $null "Unknown command: $cmd"
      }
    }
  } catch {
    Write-Response $reqId $false $null $_.Exception.Message
  }
}
