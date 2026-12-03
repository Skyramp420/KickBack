// KickBack native helper — od WheresTheApp
// Small console process that the Electron app talks to over stdin/stdout (one JSON object per line).
// Compiles with the csc.exe that ships with Windows (.NET Framework 4.x, C# 5):
//   %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize /target:exe /platform:x64 /out:KickBackHelper.exe KickBackHelper.cs
//
// Requests:  {"id":1,"cmd":"display.capture","args":{...}}
// Responses: {"id":1,"ok":true,"data":...}  or  {"id":1,"ok":false,"error":"..."}
// Events:    {"event":"pad","type":"guide"}  (sent any time)

using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace KickBack
{
    // ------------------------------------------------------------------ JSON (tiny, no dependencies)
    public static class Json
    {
        public static string Write(object o)
        {
            var sb = new StringBuilder();
            WriteValue(sb, o);
            return sb.ToString();
        }

        static void WriteValue(StringBuilder sb, object o)
        {
            if (o == null) { sb.Append("null"); return; }
            if (o is string) { WriteString(sb, (string)o); return; }
            if (o is bool) { sb.Append((bool)o ? "true" : "false"); return; }
            if (o is int || o is long || o is uint || o is short || o is ushort || o is byte)
            { sb.Append(Convert.ToInt64(o).ToString(CultureInfo.InvariantCulture)); return; }
            if (o is double || o is float)
            { sb.Append(Convert.ToDouble(o).ToString("R", CultureInfo.InvariantCulture)); return; }
            var dict = o as IDictionary;
            if (dict != null)
            {
                sb.Append('{');
                bool first = true;
                foreach (DictionaryEntry e in dict)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    WriteString(sb, e.Key.ToString());
                    sb.Append(':');
                    WriteValue(sb, e.Value);
                }
                sb.Append('}');
                return;
            }
            var list = o as IEnumerable;
            if (list != null)
            {
                sb.Append('[');
                bool first = true;
                foreach (var item in list)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    WriteValue(sb, item);
                }
                sb.Append(']');
                return;
            }
            WriteString(sb, o.ToString());
        }

        static void WriteString(StringBuilder sb, string s)
        {
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }

        public static object Parse(string s)
        {
            int i = 0;
            var v = ParseValue(s, ref i);
            return v;
        }

        static void Ws(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
        }

        static object ParseValue(string s, ref int i)
        {
            Ws(s, ref i);
            if (i >= s.Length) throw new Exception("Unexpected end of JSON");
            char c = s[i];
            if (c == '{')
            {
                var d = new Dictionary<string, object>();
                i++;
                Ws(s, ref i);
                if (s[i] == '}') { i++; return d; }
                while (true)
                {
                    Ws(s, ref i);
                    string key = ParseString(s, ref i);
                    Ws(s, ref i);
                    if (s[i] != ':') throw new Exception("Expected :");
                    i++;
                    d[key] = ParseValue(s, ref i);
                    Ws(s, ref i);
                    if (s[i] == ',') { i++; continue; }
                    if (s[i] == '}') { i++; return d; }
                    throw new Exception("Expected , or }");
                }
            }
            if (c == '[')
            {
                var l = new List<object>();
                i++;
                Ws(s, ref i);
                if (s[i] == ']') { i++; return l; }
                while (true)
                {
                    l.Add(ParseValue(s, ref i));
                    Ws(s, ref i);
                    if (s[i] == ',') { i++; continue; }
                    if (s[i] == ']') { i++; return l; }
                    throw new Exception("Expected , or ]");
                }
            }
            if (c == '"') return ParseString(s, ref i);
            if (s.Substring(i).StartsWith("true")) { i += 4; return true; }
            if (s.Substring(i).StartsWith("false")) { i += 5; return false; }
            if (s.Substring(i).StartsWith("null")) { i += 4; return null; }
            int start = i;
            while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
            return double.Parse(s.Substring(start, i - start), CultureInfo.InvariantCulture);
        }

        static string ParseString(string s, ref int i)
        {
            if (s[i] != '"') throw new Exception("Expected string");
            i++;
            var sb = new StringBuilder();
            while (s[i] != '"')
            {
                char c = s[i];
                if (c == '\\')
                {
                    i++;
                    char e = s[i];
                    if (e == 'n') sb.Append('\n');
                    else if (e == 'r') sb.Append('\r');
                    else if (e == 't') sb.Append('\t');
                    else if (e == 'b') sb.Append('\b');
                    else if (e == 'f') sb.Append('\f');
                    else if (e == 'u') { sb.Append((char)Convert.ToInt32(s.Substring(i + 1, 4), 16)); i += 4; }
                    else sb.Append(e);
                }
                else sb.Append(c);
                i++;
            }
            i++;
            return sb.ToString();
        }
    }

    // ------------------------------------------------------------------ Displays (Windows CCD API)
    public static class Displays
    {
        const uint QDC_ALL_PATHS = 0x1;
        const uint QDC_ONLY_ACTIVE_PATHS = 0x2;
        const uint SDC_APPLY = 0x80;
        const uint SDC_USE_SUPPLIED_DISPLAY_CONFIG = 0x20;
        const uint SDC_SAVE_TO_DATABASE = 0x200;
        const uint SDC_ALLOW_CHANGES = 0x400;
        const uint SDC_VALIDATE = 0x40;
        const int PATH_SIZE = 72;
        const int MODE_SIZE = 64;

        [DllImport("user32.dll")]
        static extern int GetDisplayConfigBufferSizes(uint flags, out uint numPaths, out uint numModes);

        [DllImport("user32.dll")]
        static extern int QueryDisplayConfig(uint flags, ref uint numPaths, [Out] byte[] paths, ref uint numModes, [Out] byte[] modes, IntPtr topologyId);

        [DllImport("user32.dll")]
        static extern int SetDisplayConfig(uint numPaths, byte[] paths, uint numModes, byte[] modes, uint flags);

        [StructLayout(LayoutKind.Sequential)]
        struct LUID { public uint Low; public int High; }

        [StructLayout(LayoutKind.Sequential)]
        struct HEADER { public uint type; public uint size; public LUID adapterId; public uint id; }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct ADAPTER_NAME
        {
            public HEADER header;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string adapterDevicePath;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct TARGET_NAME
        {
            public HEADER header;
            public uint flags;
            public uint outputTechnology;
            public ushort edidManufactureId;
            public ushort edidProductCodeId;
            public uint connectorInstance;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string monitorFriendlyDeviceName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string monitorDevicePath;
        }

        [DllImport("user32.dll", EntryPoint = "DisplayConfigGetDeviceInfo")]
        static extern int GetAdapterName(ref ADAPTER_NAME info);

        [DllImport("user32.dll", EntryPoint = "DisplayConfigGetDeviceInfo")]
        static extern int GetTargetName(ref TARGET_NAME info);

        static void Query(uint flags, out byte[] paths, out byte[] modes)
        {
            for (int attempt = 0; attempt < 5; attempt++)
            {
                uint np, nm;
                int r = GetDisplayConfigBufferSizes(flags, out np, out nm);
                if (r != 0) throw new Exception("GetDisplayConfigBufferSizes failed: " + r);
                paths = new byte[np * PATH_SIZE];
                modes = new byte[nm * MODE_SIZE];
                r = QueryDisplayConfig(flags, ref np, paths, ref nm, modes, IntPtr.Zero);
                if (r == 122) continue; // ERROR_INSUFFICIENT_BUFFER: config changed between calls
                if (r != 0) throw new Exception("QueryDisplayConfig failed: " + r);
                Array.Resize(ref paths, (int)(np * PATH_SIZE));
                Array.Resize(ref modes, (int)(nm * MODE_SIZE));
                return;
            }
            throw new Exception("QueryDisplayConfig kept changing");
        }

        static uint U32(byte[] b, int o) { return BitConverter.ToUInt32(b, o); }
        static int I32(byte[] b, int o) { return BitConverter.ToInt32(b, o); }
        static string LuidKey(byte[] b, int o) { return U32(b, o) + ":" + I32(b, o + 4); }
        static void PutLuid(byte[] b, int o, uint low, int high)
        {
            Array.Copy(BitConverter.GetBytes(low), 0, b, o, 4);
            Array.Copy(BitConverter.GetBytes(high), 0, b, o + 4, 4);
        }

        static string AdapterPath(uint low, int high)
        {
            var n = new ADAPTER_NAME();
            n.header.type = 4; // DISPLAYCONFIG_DEVICE_INFO_GET_ADAPTER_NAME
            n.header.size = (uint)Marshal.SizeOf(typeof(ADAPTER_NAME));
            n.header.adapterId.Low = low;
            n.header.adapterId.High = high;
            return GetAdapterName(ref n) == 0 ? n.adapterDevicePath : "";
        }

        static TARGET_NAME TargetName(uint low, int high, uint id)
        {
            var n = new TARGET_NAME();
            n.header.type = 2; // DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME
            n.header.size = (uint)Marshal.SizeOf(typeof(TARGET_NAME));
            n.header.adapterId.Low = low;
            n.header.adapterId.High = high;
            n.header.id = id;
            GetTargetName(ref n);
            return n;
        }

        // Describe the active displays in a byte config in human terms.
        static List<object> Describe(byte[] paths, byte[] modes)
        {
            var list = new List<object>();
            int count = paths.Length / PATH_SIZE;
            for (int p = 0; p < count; p++)
            {
                int o = p * PATH_SIZE;
                uint pathFlags = U32(paths, o + 68);
                if ((pathFlags & 1) == 0) continue; // not active
                uint srcMode = U32(paths, o + 12);
                uint tgtLow = U32(paths, o + 20);
                int tgtHigh = I32(paths, o + 24);
                uint tgtId = U32(paths, o + 28);
                uint num = U32(paths, o + 48), den = U32(paths, o + 52);
                var d = new Dictionary<string, object>();
                var tn = TargetName(tgtLow, tgtHigh, tgtId);
                d["name"] = string.IsNullOrEmpty(tn.monitorFriendlyDeviceName) ? "Displej " + (p + 1) : tn.monitorFriendlyDeviceName;
                d["devicePath"] = tn.monitorDevicePath ?? "";
                d["targetId"] = tgtId;
                d["hz"] = den == 0 ? 0 : Math.Round((double)num / den, 2);
                if (srcMode != 0xFFFFFFFF && (srcMode + 1) * MODE_SIZE <= modes.Length)
                {
                    int m = (int)srcMode * MODE_SIZE;
                    d["width"] = U32(modes, m + 16);
                    d["height"] = U32(modes, m + 20);
                    int x = I32(modes, m + 28), y = I32(modes, m + 32);
                    d["x"] = x;
                    d["y"] = y;
                    d["primary"] = x == 0 && y == 0;
                }
                list.Add(d);
            }
            return list;
        }

        public static object List()
        {
            byte[] paths, modes;
            Query(QDC_ONLY_ACTIVE_PATHS, out paths, out modes);
            return Describe(paths, modes);
        }

        public static object Capture()
        {
            byte[] paths, modes;
            Query(QDC_ONLY_ACTIVE_PATHS, out paths, out modes);
            var adapters = new Dictionary<string, object>();
            int count = paths.Length / PATH_SIZE;
            for (int p = 0; p < count; p++)
            {
                foreach (int off in new int[] { 0, 20 })
                {
                    string key = LuidKey(paths, p * PATH_SIZE + off);
                    if (!adapters.ContainsKey(key))
                        adapters[key] = AdapterPath(U32(paths, p * PATH_SIZE + off), I32(paths, p * PATH_SIZE + off + 4));
                }
            }
            var snap = new Dictionary<string, object>();
            snap["v"] = 1;
            snap["paths"] = Convert.ToBase64String(paths);
            snap["modes"] = Convert.ToBase64String(modes);
            snap["adapters"] = adapters;
            snap["displays"] = Describe(paths, modes);
            snap["capturedAt"] = DateTime.UtcNow.ToString("o");
            return snap;
        }

        // Adapter LUIDs change on every boot, so map the saved ones to today's by device path.
        static Dictionary<string, string> BuildLuidMap(Dictionary<string, object> savedAdapters)
        {
            byte[] paths, modes;
            Query(QDC_ALL_PATHS, out paths, out modes);
            var current = new Dictionary<string, string>(); // devicePath -> luid
            var currentKeys = new List<string>();
            int count = paths.Length / PATH_SIZE;
            for (int p = 0; p < count; p++)
            {
                string key = LuidKey(paths, p * PATH_SIZE);
                if (currentKeys.Contains(key)) continue;
                currentKeys.Add(key);
                string dev = AdapterPath(U32(paths, p * PATH_SIZE), I32(paths, p * PATH_SIZE + 4));
                if (!string.IsNullOrEmpty(dev) && !current.ContainsKey(dev.ToLowerInvariant()))
                    current[dev.ToLowerInvariant()] = key;
            }
            var map = new Dictionary<string, string>();
            foreach (var kv in savedAdapters)
            {
                string dev = (kv.Value as string ?? "").ToLowerInvariant();
                if (current.ContainsKey(dev)) map[kv.Key] = current[dev];
                else if (currentKeys.Count == 1) map[kv.Key] = currentKeys[0];
            }
            return map;
        }

        static void Patch(byte[] b, int off, Dictionary<string, string> map)
        {
            string key = LuidKey(b, off);
            string to;
            if (!map.TryGetValue(key, out to)) return;
            var parts = to.Split(':');
            PutLuid(b, off, uint.Parse(parts[0]), int.Parse(parts[1]));
        }

        public static object Apply(Dictionary<string, object> snap)
        {
            byte[] paths = Convert.FromBase64String((string)snap["paths"]);
            byte[] modes = Convert.FromBase64String((string)snap["modes"]);
            var adapters = snap.ContainsKey("adapters") ? snap["adapters"] as Dictionary<string, object> : null;
            if (adapters != null)
            {
                var map = BuildLuidMap(adapters);
                for (int p = 0; p < paths.Length / PATH_SIZE; p++)
                {
                    Patch(paths, p * PATH_SIZE, map);
                    Patch(paths, p * PATH_SIZE + 20, map);
                }
                for (int m = 0; m < modes.Length / MODE_SIZE; m++)
                    Patch(modes, m * MODE_SIZE + 8, map);
            }
            uint np = (uint)(paths.Length / PATH_SIZE), nm = (uint)(modes.Length / MODE_SIZE);
            uint baseFlags = SDC_USE_SUPPLIED_DISPLAY_CONFIG | SDC_ALLOW_CHANGES;
            int r = SetDisplayConfig(np, paths, nm, modes, baseFlags | SDC_APPLY | SDC_SAVE_TO_DATABASE);
            if (r != 0) r = SetDisplayConfig(np, paths, nm, modes, baseFlags | SDC_APPLY);
            if (r != 0)
            {
                string why = r == 87 ? "Windows odmietol uložené nastavenie (je projektor zapojený a zapnutý?)" :
                             r == 1610 ? "Konfigurácia sa nedá použiť" : "Chyba " + r;
                throw new Exception(why);
            }
            return List();
        }
    }

    // ------------------------------------------------------------------ Desktop icon positions
    public static class DesktopIcons
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr FindWindow(string cls, string name);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
        [DllImport("user32.dll")]
        static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("kernel32.dll")]
        static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll")]
        static extern IntPtr VirtualAllocEx(IntPtr proc, IntPtr addr, UIntPtr size, uint type, uint protect);
        [DllImport("kernel32.dll")]
        static extern bool VirtualFreeEx(IntPtr proc, IntPtr addr, UIntPtr size, uint type);
        [DllImport("kernel32.dll")]
        static extern bool ReadProcessMemory(IntPtr proc, IntPtr addr, byte[] buf, UIntPtr size, out UIntPtr read);
        [DllImport("kernel32.dll")]
        static extern bool WriteProcessMemory(IntPtr proc, IntPtr addr, byte[] buf, UIntPtr size, out UIntPtr written);

        const uint LVM_GETITEMCOUNT = 0x1004;
        const uint LVM_SETITEMPOSITION = 0x100F;
        const uint LVM_GETITEMPOSITION = 0x1010;
        const uint LVM_GETITEMTEXTW = 0x1073;

        static IntPtr FindListView()
        {
            IntPtr progman = FindWindow("Progman", null);
            IntPtr defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            IntPtr worker = IntPtr.Zero;
            while (defView == IntPtr.Zero)
            {
                worker = FindWindowEx(IntPtr.Zero, worker, "WorkerW", null);
                if (worker == IntPtr.Zero) break;
                defView = FindWindowEx(worker, IntPtr.Zero, "SHELLDLL_DefView", null);
            }
            if (defView == IntPtr.Zero) throw new Exception("Plocha sa nenašla");
            IntPtr lv = FindWindowEx(defView, IntPtr.Zero, "SysListView32", "FolderView");
            if (lv == IntPtr.Zero) throw new Exception("Zoznam ikon na ploche sa nenašiel");
            return lv;
        }

        public static object Save()
        {
            IntPtr lv = FindListView();
            uint pid;
            GetWindowThreadProcessId(lv, out pid);
            IntPtr proc = OpenProcess(0x0008 | 0x0010 | 0x0020 | 0x0400, false, pid);
            if (proc == IntPtr.Zero) throw new Exception("Nedá sa otvoriť Prieskumník");
            var result = new List<object>();
            IntPtr mem = VirtualAllocEx(proc, IntPtr.Zero, (UIntPtr)4096, 0x1000 | 0x2000, 0x04);
            try
            {
                int count = (int)SendMessage(lv, LVM_GETITEMCOUNT, IntPtr.Zero, IntPtr.Zero);
                long baseAddr = mem.ToInt64();
                IntPtr ptPtr = mem;                          // POINT at +0
                IntPtr itemPtr = new IntPtr(baseAddr + 64);  // LVITEMW at +64 (88 bytes, x64 layout)
                IntPtr textPtr = new IntPtr(baseAddr + 512); // text buffer at +512 (1040 bytes)
                UIntPtr io;
                for (int i = 0; i < count; i++)
                {
                    SendMessage(lv, LVM_GETITEMPOSITION, new IntPtr(i), ptPtr);
                    var pt = new byte[8];
                    ReadProcessMemory(proc, ptPtr, pt, (UIntPtr)8, out io);

                    var item = new byte[88];
                    Array.Copy(BitConverter.GetBytes(textPtr.ToInt64()), 0, item, 24, 8); // pszText
                    Array.Copy(BitConverter.GetBytes(520), 0, item, 32, 4);               // cchTextMax
                    WriteProcessMemory(proc, itemPtr, item, (UIntPtr)88, out io);
                    int len = (int)SendMessage(lv, LVM_GETITEMTEXTW, new IntPtr(i), itemPtr);
                    var text = new byte[1040];
                    ReadProcessMemory(proc, textPtr, text, (UIntPtr)1040, out io);
                    string name = Encoding.Unicode.GetString(text, 0, Math.Max(0, Math.Min(len, 519)) * 2);

                    var d = new Dictionary<string, object>();
                    d["name"] = name;
                    d["x"] = BitConverter.ToInt32(pt, 0);
                    d["y"] = BitConverter.ToInt32(pt, 4);
                    result.Add(d);
                }
            }
            finally
            {
                VirtualFreeEx(proc, mem, UIntPtr.Zero, 0x8000);
                CloseHandle(proc);
            }
            return result;
        }

        public static object Restore(List<object> saved)
        {
            var wanted = new Dictionary<string, int[]>();
            foreach (var o in saved)
            {
                var d = o as Dictionary<string, object>;
                if (d == null) continue;
                string n = d["name"] as string;
                if (n == null || wanted.ContainsKey(n)) continue;
                wanted[n] = new int[] { Convert.ToInt32(d["x"]), Convert.ToInt32(d["y"]) };
            }
            var now = (List<object>)Save();
            IntPtr lv = FindListView();
            int moved = 0;
            for (int i = 0; i < now.Count; i++)
            {
                var d = (Dictionary<string, object>)now[i];
                int[] xy;
                if (!wanted.TryGetValue((string)d["name"], out xy)) continue;
                int lp = (xy[1] << 16) | (xy[0] & 0xFFFF);
                SendMessage(lv, LVM_SETITEMPOSITION, new IntPtr(i), new IntPtr(lp));
                moved++;
            }
            var r = new Dictionary<string, object>();
            r["moved"] = moved;
            r["total"] = now.Count;
            return r;
        }
    }

    // ------------------------------------------------------------------ Audio (Core Audio COM)
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int Item(uint index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out int state);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROPERTYKEY { public Guid fmtid; public int pid; }

    [StructLayout(LayoutKind.Sequential)]
    struct PROPVARIANT { public ushort vt; public ushort r1; public ushort r2; public ushort r3; public IntPtr p; public IntPtr p2; }

    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint index, out PROPERTYKEY key);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
    }

    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat();
        [PreserveSig] int GetDeviceFormat();
        [PreserveSig] int ResetDeviceFormat();
        [PreserveSig] int SetDeviceFormat();
        [PreserveSig] int GetProcessingPeriod();
        [PreserveSig] int SetProcessingPeriod();
        [PreserveSig] int GetShareMode();
        [PreserveSig] int SetShareMode();
        [PreserveSig] int GetPropertyValue();
        [PreserveSig] int SetPropertyValue();
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string deviceId, int role);
        [PreserveSig] int SetEndpointVisibility();
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int GetChannelCount(out uint count);
        [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid ctx);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolumeLevel(out float level);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(uint ch, float level, ref Guid ctx);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
        [PreserveSig] int GetChannelVolumeLevel(uint ch, out float level);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint ch, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    public static class Audio
    {
        static readonly Guid CLSID_Enumerator = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
        static readonly Guid CLSID_PolicyConfig = new Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9");
        static Guid IID_EndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");

        static IMMDeviceEnumerator Enumerator()
        {
            return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(CLSID_Enumerator));
        }

        static string FriendlyName(IMMDevice dev)
        {
            IPropertyStore store;
            if (dev.OpenPropertyStore(0, out store) != 0) return "";
            var key = new PROPERTYKEY();
            key.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0");
            key.pid = 14;
            PROPVARIANT v;
            if (store.GetValue(ref key, out v) != 0) return "";
            return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "";
        }

        // flow: 0 = output (render), 1 = input (capture)
        public static object List(int flow)
        {
            var en = Enumerator();
            IMMDeviceCollection col;
            en.EnumAudioEndpoints(flow, 1 /* ACTIVE */, out col);
            IMMDevice def;
            string defId = "";
            if (en.GetDefaultAudioEndpoint(flow, 0, out def) == 0) def.GetId(out defId);
            uint count;
            col.GetCount(out count);
            var list = new List<object>();
            for (uint i = 0; i < count; i++)
            {
                IMMDevice dev;
                col.Item(i, out dev);
                string id;
                dev.GetId(out id);
                var d = new Dictionary<string, object>();
                d["id"] = id;
                d["name"] = FriendlyName(dev);
                d["isDefault"] = id == defId;
                list.Add(d);
            }
            return list;
        }

        public static object SetDefault(string id)
        {
            var pc = (IPolicyConfig)Activator.CreateInstance(Type.GetTypeFromCLSID(CLSID_PolicyConfig));
            for (int role = 0; role < 3; role++)
            {
                int r = pc.SetDefaultEndpoint(id, role);
                if (r != 0) throw new Exception("Zvukové zariadenie sa nedá nastaviť (" + r + ")");
            }
            return true;
        }

        public static object ToggleMicMute()
        {
            var en = Enumerator();
            IMMDevice dev;
            if (en.GetDefaultAudioEndpoint(1, 0, out dev) != 0) throw new Exception("Nenašiel sa mikrofón");
            object o;
            dev.Activate(ref IID_EndpointVolume, 23, IntPtr.Zero, out o);
            var vol = (IAudioEndpointVolume)o;
            bool muted;
            vol.GetMute(out muted);
            Guid ctx = Guid.Empty;
            vol.SetMute(!muted, ref ctx);
            return !muted;
        }

        public static object MicMuted()
        {
            var en = Enumerator();
            IMMDevice dev;
            if (en.GetDefaultAudioEndpoint(1, 0, out dev) != 0) return false;
            object o;
            dev.Activate(ref IID_EndpointVolume, 23, IntPtr.Zero, out o);
            bool muted;
            ((IAudioEndpointVolume)o).GetMute(out muted);
            return muted;
        }
    }


    // ------------------------------------------------------------------ Per-app volume (Core Audio sessions)
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(IntPtr a, int b, out IntPtr c);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr a, int b, out IntPtr c);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }

    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr name);
        [PreserveSig] int SetDisplayName();
        [PreserveSig] int GetIconPath(out IntPtr path);
        [PreserveSig] int SetIconPath();
        [PreserveSig] int GetGroupingParam(out Guid g);
        [PreserveSig] int SetGroupingParam();
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
        [PreserveSig] int GetSessionIdentifier(out IntPtr id);
        [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
        [PreserveSig] int GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    public static class Mixer
    {
        static readonly Guid CLSID_Enumerator = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
        static Guid IID_SessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        static Guid IID_EndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");

        static IMMDevice DefaultOutput()
        {
            var en = (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(CLSID_Enumerator));
            IMMDevice dev;
            if (en.GetDefaultAudioEndpoint(0, 0, out dev) != 0) throw new Exception("Nenašiel sa zvukový výstup");
            return dev;
        }

        static string ProcName(uint pid)
        {
            if (pid == 0) return "System";
            try { return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; }
            catch (Exception) { return ""; }
        }

        // Every active audio session on every active output (default device first). Apps routed to a
        // virtual device (Sonar, MixItUp, VoiceMeeter...) are not on the default one.
        static List<KeyValuePair<string, ISimpleAudioVolume>> Sessions()
        {
            var list = new List<KeyValuePair<string, ISimpleAudioVolume>>();
            var en = (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(CLSID_Enumerator));
            var devices = new List<IMMDevice>();
            string defId = null;
            IMMDevice def;
            if (en.GetDefaultAudioEndpoint(0, 0, out def) == 0) { devices.Add(def); def.GetId(out defId); }
            IMMDeviceCollection col;
            if (en.EnumAudioEndpoints(0, 1, out col) == 0)
            {
                uint count;
                col.GetCount(out count);
                for (uint i = 0; i < count; i++)
                {
                    IMMDevice d;
                    if (col.Item(i, out d) != 0) continue;
                    string id;
                    d.GetId(out id);
                    if (id != defId) devices.Add(d);
                }
            }
            foreach (var dev in devices)
            {
                try { AddSessions(dev, list); } catch (Exception) { /* device went away */ }
            }
            return list;
        }

        static void AddSessions(IMMDevice dev, List<KeyValuePair<string, ISimpleAudioVolume>> list)
        {
            object o;
            if (dev.Activate(ref IID_SessionManager2, 23, IntPtr.Zero, out o) != 0) return;
            var mgr = (IAudioSessionManager2)o;
            IAudioSessionEnumerator en;
            if (mgr.GetSessionEnumerator(out en) != 0) return;
            int count;
            en.GetCount(out count);
            for (int i = 0; i < count; i++)
            {
                object sess;
                if (en.GetSession(i, out sess) != 0 || sess == null) continue;
                var c2 = sess as IAudioSessionControl2;
                var vol = sess as ISimpleAudioVolume;
                if (c2 == null || vol == null) continue;
                int state;
                c2.GetState(out state);
                if (state == 2) continue; // expired
                uint pid;
                c2.GetProcessId(out pid);
                bool system = c2.IsSystemSoundsSession() == 0;
                string name = system ? "System" : ProcName(pid);
                if (name.Length == 0) continue;
                list.Add(new KeyValuePair<string, ISimpleAudioVolume>(name, vol));
            }
        }

        public static object List()
        {
            var seen = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            var result = new List<object>();
            foreach (var kv in Sessions())
            {
                if (seen.ContainsKey(kv.Key)) continue;
                float level; bool muted;
                kv.Value.GetMasterVolume(out level);
                kv.Value.GetMute(out muted);
                var d = new Dictionary<string, object>();
                d["name"] = kv.Key;
                d["volume"] = Math.Round(level, 3);
                d["muted"] = muted;
                seen[kv.Key] = d;
                result.Add(d);
            }
            return result;
        }

        public static object SetApp(string name, object volume, object mute)
        {
            Guid ctx = Guid.Empty;
            int n = 0;
            foreach (var kv in Sessions())
            {
                if (!string.Equals(kv.Key, name, StringComparison.OrdinalIgnoreCase)) continue;
                if (volume != null) kv.Value.SetMasterVolume((float)Math.Max(0, Math.Min(1, Convert.ToDouble(volume))), ref ctx);
                if (mute != null) kv.Value.SetMute(Convert.ToBoolean(mute), ref ctx);
                n++;
            }
            if (n == 0) throw new Exception(name + " práve neprehráva zvuk");
            return n;
        }

        static IAudioEndpointVolume Master()
        {
            object o;
            DefaultOutput().Activate(ref IID_EndpointVolume, 23, IntPtr.Zero, out o);
            return (IAudioEndpointVolume)o;
        }

        public static object GetMaster()
        {
            var m = Master();
            float level; bool muted;
            m.GetMasterVolumeLevelScalar(out level);
            m.GetMute(out muted);
            var d = new Dictionary<string, object>();
            d["volume"] = Math.Round(level, 3);
            d["muted"] = muted;
            return d;
        }

        public static object SetMaster(object volume, object mute)
        {
            var m = Master();
            Guid ctx = Guid.Empty;
            if (volume != null) m.SetMasterVolumeLevelScalar((float)Math.Max(0, Math.Min(1, Convert.ToDouble(volume))), ref ctx);
            if (mute != null) m.SetMute(Convert.ToBoolean(mute), ref ctx);
            return GetMaster();
        }
    }

    // ------------------------------------------------------------------ Processes (is the game still running?)
    public static class Procs
    {
        [DllImport("kernel32.dll")]
        static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);

        static string ImagePath(int pid)
        {
            IntPtr h = OpenProcess(0x1000, false, (uint)pid); // PROCESS_QUERY_LIMITED_INFORMATION
            if (h == IntPtr.Zero) return null;
            try
            {
                var sb = new StringBuilder(1024);
                int size = sb.Capacity;
                return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : null;
            }
            finally { CloseHandle(h); }
        }

        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumProc cb, IntPtr l);
        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();
        [StructLayout(LayoutKind.Sequential)]
        struct RECT { public int left, top, right, bottom; }
        [DllImport("user32.dll")]
        static extern bool GetWindowRect(IntPtr h, out RECT r);

        static List<string> Roots(List<object> dirs)
        {
            var roots = new List<string>();
            foreach (var d in dirs)
            {
                string s = (d as string ?? "").TrimEnd('\\', '/');
                if (s.Length > 3) roots.Add(s.ToLowerInvariant() + "\\");
            }
            return roots;
        }

        static bool IsUnder(string path, List<string> roots)
        {
            if (path == null) return false;
            string low = path.ToLowerInvariant();
            foreach (var r in roots) if (low.StartsWith(r)) return true;
            return false;
        }

        // Visible top-level windows of processes started from the game's folder, with their size.
        // A big one means the game itself is up (a small one is usually a pre-launcher or splash).
        public static object Windows(List<object> dirs)
        {
            var roots = Roots(dirs);
            var result = new List<object>();
            if (roots.Count == 0) return result;
            var cache = new Dictionary<uint, bool>();
            IntPtr fg = GetForegroundWindow();
            EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                if (!IsWindowVisible(h) || IsIconic(h)) return true;
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                bool under;
                if (!cache.TryGetValue(pid, out under)) { under = IsUnder(ImagePath((int)pid), roots); cache[pid] = under; }
                if (!under) return true;
                RECT r;
                if (!GetWindowRect(h, out r)) return true;
                int w = r.right - r.left, ht = r.bottom - r.top;
                if (w < 64 || ht < 64) return true;
                var e = new Dictionary<string, object>();
                e["pid"] = pid;
                e["w"] = w;
                e["h"] = ht;
                e["fg"] = h == fg;
                result.Add(e);
                return true;
            }, IntPtr.Zero);
            return result;
        }

        // Processes whose executable lives inside one of the given folders.
        public static object Under(List<object> dirs)
        {
            var roots = Roots(dirs);
            var result = new List<object>();
            if (roots.Count == 0) return result;
            foreach (var p in System.Diagnostics.Process.GetProcesses())
            {
                string path = ImagePath(p.Id);
                if (path == null) continue;
                string low = path.ToLowerInvariant();
                foreach (var r in roots)
                {
                    if (!low.StartsWith(r)) continue;
                    var e = new Dictionary<string, object>();
                    e["pid"] = p.Id;
                    e["name"] = p.ProcessName;
                    result.Add(e);
                    break;
                }
            }
            return result;
        }
    }

    // ------------------------------------------------------------------ Game tracker
    // One call that tells KickBack everything about a starting / running game: which processes
    // belong to it (by folder, by Xbox package, by exe name, or as a child of one of those) and
    // which windows are up, how big they are on their own monitor, and what has the focus.
    public static class Tracker
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PROCESSENTRY32W
        {
            public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID;
            public uint th32ModuleID; public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
        }
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W e);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W e);
        [DllImport("kernel32.dll")]
        static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);
        [DllImport("kernel32.dll")]
        static extern bool GetProcessTimes(IntPtr h, out long creation, out long exit, out long kernel, out long user);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern int GetPackageFamilyName(IntPtr h, ref uint len, StringBuilder name);

        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumProc cb, IntPtr l);
        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        static extern IntPtr GetWindow(IntPtr h, uint cmd);
        [DllImport("user32.dll")]
        static extern int GetWindowLong(IntPtr h, int index);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
        [StructLayout(LayoutKind.Sequential)]
        struct RECT { public int left, top, right, bottom; }
        [StructLayout(LayoutKind.Sequential)]
        struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
        [DllImport("user32.dll")]
        static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")]
        static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
        [DllImport("user32.dll")]
        static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
        [DllImport("dwmapi.dll")]
        static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);

        class Proc { public uint pid, ppid; public string name, path, pkg; public double start; public bool probed; }
        static readonly Dictionary<uint, Proc> cache = new Dictionary<uint, Proc>();
        static bool pkgApi = true;

        static void Probe(Proc p)
        {
            p.probed = true;
            IntPtr h = OpenProcess(0x1000, false, p.pid); // PROCESS_QUERY_LIMITED_INFORMATION
            if (h == IntPtr.Zero) return;
            try
            {
                var sb = new StringBuilder(1024);
                int size = sb.Capacity;
                if (QueryFullProcessImageName(h, 0, sb, ref size)) p.path = sb.ToString();
                long c, e, k, u;
                if (GetProcessTimes(h, out c, out e, out k, out u) && c > 0) p.start = (c - 116444736000000000L) / 10000.0;
                if (pkgApi)
                {
                    try
                    {
                        uint len = 256;
                        var pk = new StringBuilder((int)len);
                        if (GetPackageFamilyName(h, ref len, pk) == 0) p.pkg = pk.ToString();
                    }
                    catch (EntryPointNotFoundException) { pkgApi = false; }
                }
            }
            finally { CloseHandle(h); }
        }

        // Every process with its parent; the expensive bits (path, start, package) are looked up
        // once per process and cached, so a scan every half second stays cheap.
        static List<Proc> Processes()
        {
            var list = new List<Proc>();
            var alive = new HashSet<uint>();
            IntPtr snap = CreateToolhelp32Snapshot(2, 0);
            if (snap == new IntPtr(-1) || snap == IntPtr.Zero) return list;
            try
            {
                var e = new PROCESSENTRY32W();
                e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (!Process32FirstW(snap, ref e)) return list;
                do
                {
                    uint pid = e.th32ProcessID;
                    if (pid == 0 || pid == 4) continue;
                    Proc p;
                    if (!cache.TryGetValue(pid, out p) || p.name != e.szExeFile || p.ppid != e.th32ParentProcessID)
                    {
                        p = new Proc();
                        p.pid = pid; p.ppid = e.th32ParentProcessID; p.name = e.szExeFile;
                        cache[pid] = p;
                    }
                    alive.Add(pid);
                    list.Add(p);
                } while (Process32NextW(snap, ref e));
            }
            finally { CloseHandle(snap); }
            var dead = new List<uint>();
            foreach (var k in cache.Keys) if (!alive.Contains(k)) dead.Add(k);
            foreach (var k in dead) cache.Remove(k);
            return list;
        }

        static HashSet<string> LowerSet(Dictionary<string, object> args, string key)
        {
            var set = new HashSet<string>();
            if (args == null || !args.ContainsKey(key) || !(args[key] is List<object>)) return set;
            foreach (var o in (List<object>)args[key]) { var s = o as string; if (!string.IsNullOrEmpty(s)) set.Add(s.ToLowerInvariant()); }
            return set;
        }

        static Dictionary<string, object> ProcJson(Proc p, string why)
        {
            var d = new Dictionary<string, object>();
            d["pid"] = p.pid; d["ppid"] = p.ppid; d["name"] = p.name; d["path"] = p.path; d["start"] = p.start; d["why"] = why;
            if (p.pkg != null) d["pkg"] = p.pkg;
            return d;
        }

        public static object Scan(Dictionary<string, object> args)
        {
            var roots = new List<string>();
            foreach (var d in LowerSet(args, "dirs")) { string r = d.TrimEnd('\\', '/'); if (r.Length > 3) roots.Add(r + "\\"); }
            var families = LowerSet(args, "families");
            var names = LowerSet(args, "names");
            var stores = LowerSet(args, "stores");
            var known = new HashSet<uint>();
            if (args != null && args.ContainsKey("pids") && args["pids"] is List<object>)
                foreach (var o in (List<object>)args["pids"]) known.Add(Convert.ToUInt32(o));
            double since = args != null && args.ContainsKey("since") ? Convert.ToDouble(args["since"]) : 0;

            var procs = Processes();
            var byPid = new Dictionary<uint, Proc>();
            foreach (var p in procs) byPid[p.pid] = p;
            var why = new Dictionary<uint, string>();

            foreach (var p in procs)
            {
                string low = p.name.ToLowerInvariant();
                bool cheap = known.Contains(p.pid) || names.Contains(low);
                if (!p.probed && (cheap || roots.Count > 0 || families.Count > 0)) Probe(p);
                if (known.Contains(p.pid)) { why[p.pid] = "known"; continue; }
                if (p.pkg != null && families.Contains(p.pkg.ToLowerInvariant())) { why[p.pid] = "pkg"; continue; }
                if (p.path != null)
                {
                    string lp = p.path.ToLowerInvariant();
                    bool under = false;
                    foreach (var r in roots) if (lp.StartsWith(r)) { under = true; break; }
                    if (under) { why[p.pid] = "dir"; continue; }
                }
                if (names.Contains(low)) why[p.pid] = "name";
            }
            // Children started by the game (anti-cheat bootstrappers, the real exe after a pre-launcher…).
            for (int pass = 0; pass < 6; pass++)
            {
                bool added = false;
                foreach (var p in procs)
                {
                    if (why.ContainsKey(p.pid) || !why.ContainsKey(p.ppid)) continue;
                    if (!p.probed) Probe(p);
                    Proc parent;
                    if (byPid.TryGetValue(p.ppid, out parent) && p.start > 0 && parent.start > 0 && p.start < parent.start) continue; // pid reused
                    if (p.start > 0 && since > 0 && p.start < since - 10000) continue;
                    string low = p.name.ToLowerInvariant();
                    if (low == "conhost.exe" || low == "werfault.exe") continue;
                    why[p.pid] = "child";
                    added = true;
                }
                if (!added) break;
            }

            IntPtr fg = GetForegroundWindow();
            uint fgPid;
            GetWindowThreadProcessId(fg, out fgPid);
            var wins = new List<object>();
            EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                if (!IsWindowVisible(h)) return true;
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                Proc p;
                if (!byPid.TryGetValue(pid, out p)) return true;
                string owner = why.ContainsKey(pid) ? "game" : stores.Contains(p.name.ToLowerInvariant()) ? "store" : h == fg ? "fg" : null;
                if (owner == null) return true;
                int cloaked;
                if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                int ex = GetWindowLong(h, -20);
                if ((ex & 0x80) != 0 && h != fg) return true; // tool windows (tray helpers, tooltips)
                bool min = IsIconic(h);
                RECT r;
                if (!GetWindowRect(h, out r)) return true;
                int w = r.right - r.left, ht = r.bottom - r.top;
                if (!min && (w < 120 || ht < 80)) return true;
                var mi = new MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                int mw = 0, mh = 0;
                if (GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) { mw = mi.rcMonitor.right - mi.rcMonitor.left; mh = mi.rcMonitor.bottom - mi.rcMonitor.top; }
                // visible part of the window on its monitor, as a share of the monitor
                double cover = 0;
                if (!min && mw > 0 && mh > 0)
                {
                    int ix = Math.Max(0, Math.Min(r.right, mi.rcMonitor.right) - Math.Max(r.left, mi.rcMonitor.left));
                    int iy = Math.Max(0, Math.Min(r.bottom, mi.rcMonitor.bottom) - Math.Max(r.top, mi.rcMonitor.top));
                    cover = Math.Round((double)ix * iy / ((double)mw * mh), 3);
                }
                var t = new StringBuilder(256); GetWindowText(h, t, 256);
                var c = new StringBuilder(128); GetClassName(h, c, 128);
                var e = new Dictionary<string, object>();
                e["hwnd"] = h.ToInt64(); e["pid"] = pid; e["proc"] = p.name; e["owner"] = owner;
                e["title"] = t.ToString(); e["cls"] = c.ToString();
                e["w"] = min ? 0 : w; e["h"] = min ? 0 : ht; e["mw"] = mw; e["mh"] = mh; e["cover"] = cover;
                e["fg"] = h == fg; e["min"] = min; e["owned"] = GetWindow(h, 4) != IntPtr.Zero;
                e["cap"] = (GetWindowLong(h, -16) & 0x00C00000) == 0x00C00000; // has a title bar (dialog / normal window)
                wins.Add(e);
                return true;
            }, IntPtr.Zero);

            var outProcs = new List<object>();
            foreach (var kv in why) outProcs.Add(ProcJson(byPid[kv.Key], kv.Value));
            var res = new Dictionary<string, object>();
            res["procs"] = outProcs;
            res["wins"] = wins;
            Proc fp;
            if (fg != IntPtr.Zero && byPid.TryGetValue(fgPid, out fp))
            {
                if (!fp.probed) Probe(fp);
                var f = ProcJson(fp, why.ContainsKey(fgPid) ? why[fgPid] : "fg");
                f["hwnd"] = fg.ToInt64();
                res["fg"] = f;
            }
            res["now"] = (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            return res;
        }
    }

    // ------------------------------------------------------------------ Keyboard (bridge to apps with global hotkeys, e.g. LookAtThis)
    public static class Keys
    {
        [DllImport("user32.dll")]
        static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("user32.dll")]
        static extern uint MapVirtualKey(uint code, uint type);

        static void Key(byte vk, bool up)
        {
            byte scan = (byte)MapVirtualKey(vk, 0);
            uint flags = up ? 2u : 0u;
            if (vk >= 0x21 && vk <= 0x2E) flags |= 1; // navigation keys are "extended"
            keybd_event(vk, scan, flags, UIntPtr.Zero);
        }

        // mask: 1 = Ctrl, 2 = Alt, 4 = Shift, 8 = Win (same as LookAtThis' fxkeys)
        public static object Send(int mask, int vk)
        {
            var mods = new List<byte>();
            if ((mask & 1) != 0) mods.Add(0x11);
            if ((mask & 2) != 0) mods.Add(0x12);
            if ((mask & 4) != 0) mods.Add(0x10);
            if ((mask & 8) != 0) mods.Add(0x5B);
            foreach (var m in mods) Key(m, false);
            Thread.Sleep(25);
            Key((byte)vk, false);
            Thread.Sleep(60); // long enough for apps that poll the key state (8-16 ms)
            Key((byte)vk, true);
            Thread.Sleep(15);
            for (int i = mods.Count - 1; i >= 0; i--) Key(mods[i], true);
            return true;
        }
    }

    // ------------------------------------------------------------------ Power
    public static class Power
    {
        [DllImport("powrprof.dll")]
        static extern bool SetSuspendState(bool hibernate, bool force, bool disableWake);

        public static object Sleep()
        {
            var t = new Thread(delegate () { Thread.Sleep(600); SetSuspendState(false, false, false); });
            t.IsBackground = true;
            t.Start();
            return true;
        }
    }

    // ------------------------------------------------------------------ Controller (XInput, incl. Guide button)
    public static class Pad
    {
        [StructLayout(LayoutKind.Sequential)]
        struct XINPUT_STATE
        {
            public uint packet;
            public ushort buttons;
            public byte lt, rt;
            public short lx, ly, rx, ry;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct XINPUT_BATTERY { public byte type; public byte level; }

        [DllImport("xinput1_4.dll", EntryPoint = "#100")]
        static extern int XInputGetStateEx(uint index, out XINPUT_STATE state);

        [DllImport("xinput1_4.dll")]
        static extern int XInputGetBatteryInformation(uint index, byte devType, out XINPUT_BATTERY info);

        [StructLayout(LayoutKind.Sequential)]
        struct XINPUT_VIBRATION { public ushort left; public ushort right; }

        [DllImport("xinput1_4.dll")]
        static extern int XInputSetState(uint index, ref XINPUT_VIBRATION v);

        [DllImport("user32.dll")]
        static extern void mouse_event(uint flags, int dx, int dy, int data, UIntPtr extra);

        // Mouse mode: left stick moves the cursor, right stick scrolls, A = left, B = right click.
        public static volatile bool MouseMode = false;

        const ushort GUIDE = 0x0400, BACK = 0x0020, START = 0x0010;
        const int HOLD_MS = 550, REPEAT_FIRST = 380, REPEAT_NEXT = 110, DEAD = 16000;

        // When true (overlay open), every button press is sent to the app, so the overlay works
        // without keyboard focus and without the browser Gamepad API.
        public static volatile bool Streaming = false;

        static readonly ushort[] BTN_MASK = { 0x1000, 0x2000, 0x4000, 0x8000, 0x0100, 0x0200, START, BACK };
        static readonly string[] BTN_NAME = { "ok", "back", "x", "y", "lb", "rb", "menu", "view" };
        static readonly string[] DIR_NAME = { "up", "down", "left", "right" };

        static void Emit(Action<Dictionary<string, object>> emit, string type, uint index, string button)
        {
            var ev = new Dictionary<string, object>();
            ev["event"] = "pad";
            ev["type"] = type;
            ev["index"] = index;
            if (button != null) ev["button"] = button;
            emit(ev);
        }

        static bool[] Dirs(XINPUT_STATE s)
        {
            ushort b = s.buttons;
            return new bool[] {
                (b & 0x1) != 0 || s.ly > DEAD,
                (b & 0x2) != 0 || s.ly < -DEAD,
                (b & 0x4) != 0 || s.lx < -DEAD,
                (b & 0x8) != 0 || s.lx > DEAD
            };
        }

        public static void Run(Action<Dictionary<string, object>> emit)
        {
            var prev = new ushort[4];
            var connected = new bool[4];
            var guideDown = new int[4];      // tick when Guide went down, 0 = up
            var guideHoldSent = new bool[4];
            var dirNext = new int[4, 4];     // next repeat tick per controller/direction, 0 = not held
            var trigNext = new int[4, 2];    // same for LT / RT (analog, treated as buttons with repeat)
            while (true)
            {
                int now = Environment.TickCount;
                for (uint i = 0; i < 4; i++)
                {
                    XINPUT_STATE s;
                    bool ok;
                    try { ok = XInputGetStateEx(i, out s) == 0; }
                    catch (Exception) { return; } // no xinput1_4 on this system
                    if (ok != connected[i])
                    {
                        connected[i] = ok;
                        Emit(emit, ok ? "connected" : "disconnected", i, null);
                    }
                    if (!ok) { prev[i] = 0; guideDown[i] = 0; continue; }
                    ushort b = s.buttons, was = prev[i];

                    // Guide: press, and a separate "hold" after HOLD_MS (so a short press can stay Steam's).
                    if ((b & GUIDE) != 0 && (was & GUIDE) == 0)
                    {
                        guideDown[i] = now == 0 ? 1 : now;
                        guideHoldSent[i] = false;
                        Emit(emit, "guide", i, null);
                    }
                    if ((b & GUIDE) != 0 && guideDown[i] != 0 && !guideHoldSent[i] && now - guideDown[i] >= HOLD_MS)
                    {
                        guideHoldSent[i] = true;
                        Emit(emit, "guideHold", i, null);
                    }
                    if ((b & GUIDE) == 0) guideDown[i] = 0;

                    if ((b & BACK) != 0 && (b & START) != 0 && !((was & BACK) != 0 && (was & START) != 0))
                        Emit(emit, "combo", i, null);
                    // View + X: save a clip (like the Create button on a PlayStation controller)
                    if ((b & BACK) != 0 && (b & 0x4000) != 0 && (was & 0x4000) == 0 && !Streaming)
                        Emit(emit, "clip", i, null);

                    if (MouseMode) MouseStep(s, was);

                    if (Streaming)
                    {
                        bool combo = (b & BACK) != 0 && (b & START) != 0;
                        for (int k = 0; k < BTN_MASK.Length; k++)
                        {
                            if (combo && (BTN_MASK[k] == BACK || BTN_MASK[k] == START)) continue;
                            if ((b & BTN_MASK[k]) != 0 && (was & BTN_MASK[k]) == 0) Emit(emit, "button", i, BTN_NAME[k]);
                        }
                        bool[] trig = { s.lt > 110, s.rt > 110 };
                        for (int t = 0; t < 2; t++)
                        {
                            if (!trig[t]) { trigNext[i, t] = 0; continue; }
                            if (trigNext[i, t] == 0 || now - trigNext[i, t] >= 0)
                            {
                                trigNext[i, t] = now + (trigNext[i, t] == 0 ? REPEAT_FIRST : REPEAT_NEXT);
                                Emit(emit, "button", i, t == 0 ? "lt" : "rt");
                            }
                        }
                        bool[] dirs = Dirs(s);
                        for (int d = 0; d < 4; d++)
                        {
                            if (!dirs[d]) { dirNext[i, d] = 0; continue; }
                            if (dirNext[i, d] == 0)
                            {
                                dirNext[i, d] = now + REPEAT_FIRST;
                                Emit(emit, "button", i, DIR_NAME[d]);
                            }
                            else if (now - dirNext[i, d] >= 0)
                            {
                                dirNext[i, d] = now + REPEAT_NEXT;
                                Emit(emit, "button", i, DIR_NAME[d]);
                            }
                        }
                    }
                    else
                    {
                        for (int d = 0; d < 4; d++) dirNext[i, d] = 0;
                    }
                    prev[i] = b;
                }
                if (!MouseMode) lastTick = 0;
                Thread.Sleep(MouseMode ? 8 : 16);
            }
        }

        [DllImport("user32.dll")]
        static extern int GetSystemMetrics(int index);

        static double fracX = 0, fracY = 0, velX = 0, velY = 0, scrollAcc = 0;
        static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
        static double lastTick = 0;

        // Radial dead zone + ease-in curve: precise when barely pushed, fast at the edge.
        static void Stick(short x, short y, out double ox, out double oy)
        {
            double ax = x / 32767.0, ay = y / 32767.0;
            double mag = Math.Sqrt(ax * ax + ay * ay);
            const double dead = 0.14;
            if (mag < dead) { ox = 0; oy = 0; return; }
            double t = Math.Min(1, (mag - dead) / (1 - dead));
            double curved = Math.Pow(t, 2.1);
            ox = ax / mag * curved;
            oy = ay / mag * curved;
        }

        static void MouseStep(XINPUT_STATE s, ushort was)
        {
            double now = clock.Elapsed.TotalSeconds;
            double dt = lastTick == 0 ? 0.008 : Math.Min(0.05, now - lastTick);
            lastTick = now;

            // Speed in pixels per second, scaled to the screen so 1440p and 4K feel the same as 1080p.
            double scale = Math.Max(1, GetSystemMetrics(1) / 1080.0);
            double max = (1500 + (s.rt / 255.0) * 2300) * scale;   // RT = turbo
            double sx, sy;
            Stick(s.lx, s.ly, out sx, out sy);
            double tx = sx * max, ty = -sy * max;
            // Short smoothing so the cursor glides instead of jumping between steps.
            double k = Math.Min(1, dt * 22);
            velX += (tx - velX) * k;
            velY += (ty - velY) * k;
            if (tx == 0 && Math.Abs(velX) < 5) velX = 0;
            if (ty == 0 && Math.Abs(velY) < 5) velY = 0;
            fracX += velX * dt;
            fracY += velY * dt;
            int dx = (int)fracX, dy = (int)fracY;
            fracX -= dx; fracY -= dy;
            if (dx != 0 || dy != 0) mouse_event(0x0001, dx, dy, 0, UIntPtr.Zero);

            // Right stick scrolls smoothly (small wheel deltas, most apps handle them).
            double rx, ry;
            Stick(s.rx, s.ry, out rx, out ry);
            scrollAcc += ry * 1400 * dt;
            if (Math.Abs(scrollAcc) >= 15) { int d = (int)scrollAcc; mouse_event(0x0800, 0, 0, d, UIntPtr.Zero); scrollAcc -= d; }

            ushort b = s.buttons;
            if ((b & 0x1000) != 0 && (was & 0x1000) == 0) mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
            if ((b & 0x1000) == 0 && (was & 0x1000) != 0) mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
            if ((b & 0x2000) != 0 && (was & 0x2000) == 0) mouse_event(0x0008, 0, 0, 0, UIntPtr.Zero);
            if ((b & 0x2000) == 0 && (was & 0x2000) != 0) mouse_event(0x0010, 0, 0, 0, UIntPtr.Zero);
        }

        public static object Rumble(int ms, double strength)
        {
            ushort v = (ushort)(Math.Max(0, Math.Min(1, strength)) * 65535);
            var on = new XINPUT_VIBRATION();
            on.left = v; on.right = (ushort)(v * 0.6);
            var off = new XINPUT_VIBRATION();
            for (uint i = 0; i < 4; i++) XInputSetState(i, ref on);
            var t = new Thread(delegate ()
            {
                Thread.Sleep(Math.Max(20, Math.Min(ms, 2000)));
                for (uint i = 0; i < 4; i++) XInputSetState(i, ref off);
            });
            t.IsBackground = true;
            t.Start();
            return true;
        }

        public static object Battery()
        {
            for (uint i = 0; i < 4; i++)
            {
                XINPUT_STATE s;
                if (XInputGetStateEx(i, out s) != 0) continue;
                XINPUT_BATTERY b;
                if (XInputGetBatteryInformation(i, 0, out b) != 0) return null;
                var d = new Dictionary<string, object>();
                d["wired"] = b.type == 1;
                d["level"] = b.level; // 0 empty .. 3 full
                return d;
            }
            return null;
        }
    }

    // ------------------------------------------------------------------ Spotify (window title + WM_APPCOMMAND)
    public static class Media
    {
        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumProc cb, IntPtr l);
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
        [DllImport("user32.dll")]
        static extern int GetWindowTextLength(IntPtr h);
        [DllImport("user32.dll")]
        static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")]
        static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

        const uint WM_APPCOMMAND = 0x0319;

        // Spotify's main window is titled "Artist - Song" while playing and "Spotify ..." when paused.
        static IntPtr FindSpotify(out string title)
        {
            var pids = new HashSet<uint>();
            foreach (var p in System.Diagnostics.Process.GetProcessesByName("Spotify")) pids.Add((uint)p.Id);
            string found = null;
            IntPtr hwnd = IntPtr.Zero;
            if (pids.Count > 0)
            {
                EnumWindows(delegate (IntPtr h, IntPtr l)
                {
                    uint pid;
                    GetWindowThreadProcessId(h, out pid);
                    if (!pids.Contains(pid)) return true;
                    int len = GetWindowTextLength(h);
                    if (len <= 0) return true;
                    var sb = new StringBuilder(len + 1);
                    GetWindowText(h, sb, len + 1);
                    string t = sb.ToString();
                    if (t == "Default IME" || t == "MSCTFIME UI" || t.StartsWith("GDI+")) return true;
                    found = t;
                    hwnd = h;
                    return false;
                }, IntPtr.Zero);
            }
            title = found;
            return hwnd;
        }

        public static object Info()
        {
            string title;
            IntPtr h = FindSpotify(out title);
            var d = new Dictionary<string, object>();
            d["running"] = h != IntPtr.Zero;
            if (h == IntPtr.Zero) return d;
            bool paused = title.StartsWith("Spotify");
            d["playing"] = !paused;
            if (!paused)
            {
                int dash = title.IndexOf(" - ");
                if (dash > 0)
                {
                    d["artist"] = title.Substring(0, dash);
                    d["title"] = title.Substring(dash + 3);
                }
                else d["title"] = title;
            }
            return d;
        }

        public static object Key(string key)
        {
            int cmd; byte vk;
            switch (key)
            {
                case "playpause": cmd = 14; vk = 0xB3; break;
                case "next": cmd = 11; vk = 0xB0; break;
                case "prev": cmd = 12; vk = 0xB1; break;
                default: throw new Exception("Neznáma akcia " + key);
            }
            string title;
            IntPtr h = FindSpotify(out title);
            if (h != IntPtr.Zero) SendMessage(h, WM_APPCOMMAND, h, new IntPtr(cmd << 16));
            else
            {
                keybd_event(vk, 0, 1, UIntPtr.Zero);
                keybd_event(vk, 0, 3, UIntPtr.Zero);
            }
            return true;
        }
    }

    // ------------------------------------------------------------------ Foreground window (the running game)
    public static class Foreground
    {
        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);

        [DllImport("user32.dll")]
        static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")]
        static extern bool BringWindowToTop(IntPtr h);
        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")]
        static extern bool AttachThreadInput(uint a, uint b, bool attach);
        [DllImport("kernel32.dll")]
        static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")]
        static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

        // Windows only lets the app that has focus give it away, so borrow the foreground
        // thread's input state (and tap Alt) to bring the overlay in front of the game.
        public static object Force(long hwnd)
        {
            IntPtr h = new IntPtr(hwnd);
            if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
            IntPtr fg = GetForegroundWindow();
            uint pid;
            uint fgThread = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out pid);
            uint cur = GetCurrentThreadId();
            bool attached = fgThread != 0 && fgThread != cur && AttachThreadInput(cur, fgThread, true);
            keybd_event(0x12, 0, 0, UIntPtr.Zero);
            keybd_event(0x12, 0, 2, UIntPtr.Zero);
            BringWindowToTop(h);
            bool ok = SetForegroundWindow(h);
            if (attached) AttachThreadInput(cur, fgThread, false);
            return ok;
        }

        public static object Get()
        {
            IntPtr h = GetForegroundWindow();
            if (h == IntPtr.Zero) return null;
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            var sb = new StringBuilder(512);
            GetWindowText(h, sb, 512);
            var d = new Dictionary<string, object>();
            d["pid"] = pid;
            d["hwnd"] = h.ToInt64();
            d["title"] = sb.ToString();
            try { d["exe"] = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; }
            catch (Exception) { d["exe"] = ""; }
            return d;
        }
    }

    // ------------------------------------------------------------------ Main loop
    public static class Program
    {
        static readonly object writeLock = new object();

        static void Send(Dictionary<string, object> msg)
        {
            string line = Json.Write(msg);
            lock (writeLock)
            {
                Console.Out.WriteLine(line);
                Console.Out.Flush();
            }
        }

        static object Arg(Dictionary<string, object> args, string name)
        {
            if (args == null || !args.ContainsKey(name)) throw new Exception("Chýba parameter " + name);
            return args[name];
        }

        static object Handle(string cmd, Dictionary<string, object> args)
        {
            switch (cmd)
            {
                case "ping": return "pong";
                case "display.list": return Displays.List();
                case "display.capture": return Displays.Capture();
                case "display.apply": return Displays.Apply((Dictionary<string, object>)Arg(args, "snapshot"));
                case "icons.save": return DesktopIcons.Save();
                case "icons.restore": return DesktopIcons.Restore((List<object>)Arg(args, "icons"));
                case "audio.list": return Audio.List(args != null && args.ContainsKey("flow") ? Convert.ToInt32(args["flow"]) : 0);
                case "audio.setDefault": return Audio.SetDefault((string)Arg(args, "id"));
                case "mic.toggle": return Audio.ToggleMicMute();
                case "mic.muted": return Audio.MicMuted();
                case "pad.battery": return Pad.Battery();
                case "window.foreground": return Foreground.Get();
                case "window.focus": return Foreground.Force(Convert.ToInt64(Arg(args, "hwnd")));
                case "pad.stream": Pad.Streaming = Convert.ToBoolean(Arg(args, "on")); return Pad.Streaming;
                case "media.info": return Media.Info();
                case "media.key": return Media.Key((string)Arg(args, "key"));
                case "mixer.list": return Mixer.List();
                case "mixer.setApp": return Mixer.SetApp((string)Arg(args, "name"), args.ContainsKey("volume") ? args["volume"] : null, args.ContainsKey("muted") ? args["muted"] : null);
                case "mixer.master": return args != null && (args.ContainsKey("volume") || args.ContainsKey("muted")) ? Mixer.SetMaster(args.ContainsKey("volume") ? args["volume"] : null, args.ContainsKey("muted") ? args["muted"] : null) : Mixer.GetMaster();
                case "proc.under": return Procs.Under((List<object>)Arg(args, "dirs"));
                case "proc.windows": return Procs.Windows((List<object>)Arg(args, "dirs"));
                case "screen.size": return ScreenSize();
                case "game.scan": return Tracker.Scan(args);
                case "pad.mouse": Pad.MouseMode = Convert.ToBoolean(Arg(args, "on")); return Pad.MouseMode;
                case "pad.rumble": return Pad.Rumble(args.ContainsKey("ms") ? Convert.ToInt32(args["ms"]) : 120, args.ContainsKey("strength") ? Convert.ToDouble(args["strength"]) : 0.5);
                case "power.sleep": return Power.Sleep();
                case "key.send": return Keys.Send(Convert.ToInt32(Arg(args, "mask")), Convert.ToInt32(Arg(args, "vk")));
                default: throw new Exception("Neznámy príkaz " + cmd);
            }
        }

        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")]
        static extern int GetSystemMetrics(int index);

        static object ScreenSize()
        {
            var d = new Dictionary<string, object>();
            d["w"] = GetSystemMetrics(0);
            d["h"] = GetSystemMetrics(1);
            return d;
        }

        [STAThread]
        public static void Main()
        {
            // Real pixels everywhere (window sizes, screen size, mouse speed), also at 125/150 % scaling.
            try { SetProcessDPIAware(); } catch (Exception) { }
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.InputEncoding = new UTF8Encoding(false);

            var padThread = new Thread(delegate () { Pad.Run(Send); });
            padThread.IsBackground = true;
            padThread.Start();

            var ready = new Dictionary<string, object>();
            ready["event"] = "ready";
            Send(ready);

            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                if (line.Trim().Length == 0) continue;
                var res = new Dictionary<string, object>();
                try
                {
                    var req = (Dictionary<string, object>)Json.Parse(line);
                    res["id"] = req.ContainsKey("id") ? req["id"] : null;
                    var args = req.ContainsKey("args") ? req["args"] as Dictionary<string, object> : null;
                    res["data"] = Handle((string)req["cmd"], args);
                    res["ok"] = true;
                }
                catch (Exception ex)
                {
                    res["ok"] = false;
                    res["error"] = ex.InnerException != null ? ex.InnerException.Message : ex.Message;
                }
                Send(res);
            }
        }
    }
}
