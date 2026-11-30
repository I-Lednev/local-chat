using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Личный чат")]
[assembly: AssemblyDescription("Обмен ссылками и файлами в локальной сети")]
[assembly: AssemblyProduct("Личный чат")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace LocalChat
{
    static class Program
    {
        const string MutexName = "LocalChat.App.v1";
        const string StopEventName = "LocalChat.Stop.v1";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunValue = "LocalChat";

        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main(string[] args)
        {
            if (args.Length > 0 && args[0].Equals("--stop", StringComparison.OrdinalIgnoreCase))
            {
                RequestStop();
                return;
            }

            try { SetProcessDPIAware(); }
            catch { }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e)
            {
                MessageBox.Show(e.Exception.Message, "Личный чат",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            };

            string dir = AppDomain.CurrentDomain.BaseDirectory;
            int port = ReadPort(dir);
            string url = "http://localhost:" + port + "/";
            bool openBrowser = true;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i].Equals("--no-browser", StringComparison.OrdinalIgnoreCase)) openBrowser = false;
            }

            bool created;
            using (Mutex mtx = new Mutex(true, MutexName, out created))
            {
                if (!created)
                {
                    if (openBrowser) OpenUrl(url);
                    return;
                }
                if (IsPortOpen(port))
                {
                    if (openBrowser) OpenUrl(url);
                    return;
                }

                bool createdEv;
                using (EventWaitHandle stopEv = new EventWaitHandle(false, EventResetMode.AutoReset, StopEventName, out createdEv))
                {
                    Application.Run(new TrayApp(dir, port, stopEv, openBrowser));
                }
                GC.KeepAlive(mtx);
            }
        }

        public static int ReadPort(string dir)
        {
            try
            {
                string path = Path.Combine(dir, "config.json");
                if (File.Exists(path))
                {
                    Match m = Regex.Match(File.ReadAllText(path), "\"port\"\\s*:\\s*(\\d+)");
                    if (m.Success)
                    {
                        int p = int.Parse(m.Groups[1].Value);
                        if (p > 0 && p < 65536) return p;
                    }
                }
            }
            catch { }
            return 8080;
        }

        public static bool IsPortOpen(int port)
        {
            try
            {
                using (TcpClient c = new TcpClient())
                {
                    IAsyncResult ar = c.BeginConnect("127.0.0.1", port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(400)) return false;
                    c.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        public static string LanUrl(int port)
        {
            string best = null;
            int bestRank = 99;
            try
            {
                foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    foreach (UnicastIPAddressInformation ua in ni.GetIPProperties().UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        string ip = ua.Address.ToString();
                        if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                        int rank = 3;
                        if (ip.StartsWith("192.168.")) rank = 0;
                        else if (ip.StartsWith("10.")) rank = 1;
                        else if (ip.StartsWith("172.")) rank = 2;
                        if (rank < bestRank) { bestRank = rank; best = ip; }
                    }
                }
            }
            catch { }
            if (best == null) best = "127.0.0.1";
            return "http://" + best + ":" + port;
        }

        public static void OpenUrl(string url)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(url);
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось открыть браузер:\n" + ex.Message, "Личный чат");
            }
        }

        public static void OpenFolder(string path)
        {
            try { Process.Start("explorer.exe", "\"" + path + "\""); }
            catch { }
        }

        public static bool AutostartEnabled()
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey))
                {
                    return k != null && k.GetValue(RunValue) != null;
                }
            }
            catch { return false; }
        }

        public static void SetAutostart(bool on)
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (on) k.SetValue(RunValue, "\"" + Application.ExecutablePath + "\"");
                    else k.DeleteValue(RunValue, false);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось изменить автозапуск:\n" + ex.Message, "Личный чат");
            }
        }

        /// <summary>Просит запущенный экземпляр закрыться; если не отвечает — завершает сервер.</summary>
        public static void RequestStop()
        {
            int port = ReadPort(AppDomain.CurrentDomain.BaseDirectory);
            try
            {
                EventWaitHandle ev;
                if (EventWaitHandle.TryOpenExisting(StopEventName, out ev))
                {
                    ev.Set();
                    ev.Close();
                }
            }
            catch { }

            for (int i = 0; i < 30 && IsPortOpen(port); i++) Thread.Sleep(200);
            if (IsPortOpen(port)) KillServerProcesses();
        }

        /// <summary>Завершает только процессы python, запущенные с server.py.</summary>
        public static void KillServerProcesses()
        {
            try
            {
                using (ManagementObjectSearcher s = new ManagementObjectSearcher(
                    "SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name LIKE 'python%'"))
                {
                    foreach (ManagementObject o in s.Get())
                    {
                        try
                        {
                            string cmd = Convert.ToString(o["CommandLine"]);
                            if (cmd == null || cmd.IndexOf("server.py", StringComparison.OrdinalIgnoreCase) < 0) continue;
                            int pid = Convert.ToInt32(o["ProcessId"]);
                            using (Process p = Process.GetProcessById(pid)) { p.Kill(); }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }
    }

    enum Phase { Init, Starting, Running, Dead }

    sealed class TrayApp : ApplicationContext
    {
        readonly string _dir;
        readonly int _port;
        readonly string _url;
        readonly string _python;
        readonly string _filesDir;
        readonly EventWaitHandle _stopEv;
        readonly bool _openBrowser;

        NotifyIcon _tray;
        ContextMenuStrip _menu;
        ToolStripMenuItem _autoItem;
        Process _proc;
        System.Windows.Forms.Timer _watch;
        Phase _phase;
        int _tries;
        bool _exiting;
        bool _opened;
        volatile bool _stopRequested;

        public TrayApp(string dir, int port, EventWaitHandle stopEv, bool openBrowser)
        {
            _dir = dir;
            _port = port;
            _url = "http://localhost:" + port + "/";
            _filesDir = Path.Combine(Path.Combine(dir, "data"), "files");
            _python = FindPython(dir);
            _stopEv = stopEv;
            _openBrowser = openBrowser;
            _phase = Phase.Init;

            BuildTray();
            StartWatch();
            WatchStopEvent();
        }

        static string FindPython(string dir)
        {
            string baseDir = Path.Combine(Path.Combine(dir, "runtime"), "python");
            string w = Path.Combine(baseDir, "pythonw.exe");
            if (File.Exists(w)) return w;
            string c = Path.Combine(baseDir, "python.exe");
            if (File.Exists(c)) return c;
            return null;
        }

        void WatchStopEvent()
        {
            Thread th = new Thread(delegate()
            {
                try { _stopEv.WaitOne(); }
                catch { }
                _stopRequested = true;
            });
            th.IsBackground = true;
            th.Start();
        }

        void BuildTray()
        {
            _menu = new ContextMenuStrip();
            _menu.ShowImageMargin = false;

            ToolStripMenuItem open = new ToolStripMenuItem("Открыть чат");
            open.Font = new Font(open.Font, FontStyle.Bold);
            open.Click += delegate { Program.OpenUrl(_url); };
            _menu.Items.Add(open);

            ToolStripMenuItem qr = new ToolStripMenuItem("QR-код для телефона");
            qr.Click += delegate { Program.OpenUrl(_url + "#qr"); };
            _menu.Items.Add(qr);

            _menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem addr = new ToolStripMenuItem("Скопировать адрес для телефона");
            addr.Click += delegate
            {
                try
                {
                    Clipboard.SetText(Program.LanUrl(_port));
                    ShowBalloon("Адрес скопирован", Program.LanUrl(_port));
                }
                catch { }
            };
            _menu.Items.Add(addr);

            ToolStripMenuItem folder = new ToolStripMenuItem("Открыть папку с файлами");
            folder.Click += delegate
            {
                try { Directory.CreateDirectory(_filesDir); } catch { }
                Program.OpenFolder(_filesDir);
            };
            _menu.Items.Add(folder);

            _menu.Items.Add(new ToolStripSeparator());

            _autoItem = new ToolStripMenuItem("Запускать при входе в Windows");
            _autoItem.CheckOnClick = true;
            _autoItem.Checked = Program.AutostartEnabled();
            _autoItem.Click += delegate { Program.SetAutostart(_autoItem.Checked); };
            _menu.Items.Add(_autoItem);

            ToolStripMenuItem restart = new ToolStripMenuItem("Перезапустить сервер");
            restart.Click += delegate { Restart(); };
            _menu.Items.Add(restart);

            _menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem exit = new ToolStripMenuItem("Выход");
            exit.Click += delegate { AskExit(); };
            _menu.Items.Add(exit);

            _menu.Opening += delegate { _autoItem.Checked = Program.AutostartEnabled(); };

            _tray = new NotifyIcon();
            _tray.Text = "Личный чат";
            try
            {
                Icon ico = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (ico != null) _tray.Icon = ico;
            }
            catch { }
            if (_tray.Icon == null) _tray.Icon = SystemIcons.Application;
            _tray.ContextMenuStrip = _menu;
            _tray.DoubleClick += delegate { Program.OpenUrl(_url); };
            _tray.Visible = true;
        }

        void StartWatch()
        {
            _watch = new System.Windows.Forms.Timer();
            _watch.Interval = 400;
            _watch.Tick += delegate { OnTick(); };
            _watch.Start();
        }

        void StartServer()
        {
            _phase = Phase.Starting;
            _tries = 0;
            if (_python == null)
            {
                _phase = Phase.Dead;
                Fatal("Рядом с программой нет папки runtime\\python.\nСкопируйте её целиком из архива.");
                return;
            }
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = _python;
                psi.Arguments = "server.py --no-browser";
                psi.WorkingDirectory = _dir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                _proc = Process.Start(psi);
            }
            catch (Exception ex)
            {
                _phase = Phase.Dead;
                Fatal("Не удалось запустить сервер:\n" + ex.Message);
            }
        }

        void OnTick()
        {
            if (_exiting) return;

            if (_stopRequested)
            {
                ExitThread();
                return;
            }

            if (_phase == Phase.Init)
            {
                StartServer();
                return;
            }

            if (_phase == Phase.Starting)
            {
                _tries++;
                if (Program.IsPortOpen(_port))
                {
                    _phase = Phase.Running;
                    _tray.Text = "Личный чат — " + Program.LanUrl(_port).Replace("http://", "");
                    if (!_opened)
                    {
                        _opened = true;
                        ShowBalloon("Личный чат запущен", "Адрес: " + Program.LanUrl(_port));
                        if (_openBrowser) Program.OpenUrl(_url);
                    }
                }
                else if (_proc != null && _proc.HasExited)
                {
                    _phase = Phase.Dead;
                    Fatal("Сервер остановился сразу после запуска.\n\n" + LogTail());
                }
                else if (_tries > 60)
                {
                    _phase = Phase.Dead;
                    Fatal("Сервер не отвечает.\n\n" + LogTail());
                }
            }
            else if (_phase == Phase.Running)
            {
                if (_proc != null && _proc.HasExited)
                {
                    _phase = Phase.Dead;
                    ShowBalloon("Сервер остановлен", "Чат не отвечает. Меню значка → «Перезапустить сервер».");
                }
            }
        }

        string LogTail()
        {
            try
            {
                string path = Path.Combine(Path.Combine(_dir, "data"), "server.log");
                if (!File.Exists(path)) return "";
                string text = File.ReadAllText(path);
                if (text.Length > 1200) text = text.Substring(text.Length - 1200);
                return text.Trim();
            }
            catch { return ""; }
        }

        void ShowBalloon(string title, string text)
        {
            try
            {
                _tray.BalloonTipTitle = title;
                _tray.BalloonTipText = text;
                _tray.ShowBalloonTip(4000);
            }
            catch { }
        }

        void Fatal(string message)
        {
            ShowBalloon("Личный чат", "Не удалось запуститься");
            MessageBox.Show(message, "Личный чат", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            ExitThread();
        }

        void Restart()
        {
            try
            {
                if (_proc != null && !_proc.HasExited)
                {
                    _proc.Kill();
                    _proc.WaitForExit(3000);
                }
            }
            catch { }
            _proc = null;
            StartServer();
        }

        void AskExit()
        {
            if (_phase == Phase.Running)
            {
                DialogResult r = MessageBox.Show(
                    "Остановить чат?\n\nТелефон потеряет доступ, пока вы снова его не запустите.",
                    "Личный чат", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (r != DialogResult.Yes) return;
            }
            ExitThread();
        }

        protected override void ExitThreadCore()
        {
            _exiting = true;
            try { if (_watch != null) _watch.Stop(); } catch { }
            try
            {
                if (_proc != null && !_proc.HasExited)
                {
                    _proc.Kill();
                    _proc.WaitForExit(3000);
                }
            }
            catch { }
            try
            {
                if (_tray != null)
                {
                    _tray.Visible = false;
                    _tray.Dispose();
                }
            }
            catch { }
            base.ExitThreadCore();
        }
    }
}
