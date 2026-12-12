using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

#if LOCAL
[assembly: AssemblyTitle("AivestorLY-Local")]
[assembly: AssemblyProduct("投行 AI 办公平台 · 本机版")]
#elif LAN
[assembly: AssemblyTitle("AivestorLY-LAN")]
[assembly: AssemblyProduct("投行 AI 办公平台 · 局域网版")]
#else
[assembly: AssemblyTitle("AivestorLY-Public")]
[assembly: AssemblyProduct("投行 AI 办公平台 · 公网版")]
#endif
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

namespace AivestorLY
{
    static class Program
    {
        [DllImport("user32.dll", SetLastError = true)]
        static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("shcore.dll", SetLastError = true)]
        static extern int SetProcessDpiAwareness(int value);

        [STAThread]
        static void Main()
        {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
            catch { try { SetProcessDpiAwareness(2); } catch { } }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Boot.PrepareRuntime();
            if (!Boot.EnsureServerConfig()) return;
            Application.Run(new MainForm());
        }
    }

    static class Boot
    {
        public static string AppRoot = Path.GetDirectoryName(Application.ExecutablePath);
        public static string BinDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AivestorLY", "bin");
#if LOCAL
        public const string DefaultBaseUrl = "http://127.0.0.1:3000";
        public const string ModeLabel = "本机";
        public const string WebViewFolder = "webview-local";
#elif LAN
        public const string DefaultBaseUrl = "http://192.168.5.58:3000";
        public const string ModeLabel = "局域网";
        public const string WebViewFolder = "webview-lan";
#else
        public const string DefaultBaseUrl = "https://your-domain.example.com";
        public const string ModeLabel = "公网";
        public const string WebViewFolder = "webview-public";
#endif
        static string baseUrl;

        public static string ServerConfigPath
        {
            get { return Path.Combine(AppRoot, "server.txt"); }
        }

        public static bool EnsureServerConfig()
        {
            if (File.Exists(ServerConfigPath)) return true;
            using (var form = new ServerSetupForm(ModeLabel == "公网" ? "" : DefaultBaseUrl))
            {
                if (form.ShowDialog() != DialogResult.OK) return false;
                try { File.WriteAllText(ServerConfigPath, form.ServerUrl); }
                catch (Exception ex)
                {
                    MessageBox.Show("无法保存服务器地址：" + ex.Message, "投行 AI", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return false;
                }
            }
            return true;
        }

        public static void SetServerUrl(string url)
        {
            baseUrl = url.Trim().TrimEnd('/');
            File.WriteAllText(ServerConfigPath, baseUrl);
        }

        public static string BaseUrl
        {
            get
            {
                if (baseUrl != null) return baseUrl;
                try
                {
                    var cfg = Path.Combine(AppRoot, "server.txt");
                    if (File.Exists(cfg))
                    {
                        var value = File.ReadAllText(cfg).Trim().TrimEnd('/');
                        Uri uri;
                        if (Uri.TryCreate(value, UriKind.Absolute, out uri) && (uri.Scheme == "http" || uri.Scheme == "https"))
                        {
                            baseUrl = value;
                            return baseUrl;
                        }
                    }
                }
                catch { }
                baseUrl = DefaultBaseUrl;
                return baseUrl;
            }
        }

        public static bool IsLocalServer
        {
            get
            {
                try
                {
                    var host = new Uri(BaseUrl).Host;
                    return host == "127.0.0.1" || host.Equals("localhost", StringComparison.OrdinalIgnoreCase);
                }
                catch { return false; }
            }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool SetDllDirectory(string path);

        public static void PrepareRuntime()
        {
            try
            {
                Directory.CreateDirectory(BinDir);
                Extract("Microsoft.Web.WebView2.Core.dll", BinDir);
                Extract("Microsoft.Web.WebView2.WinForms.dll", BinDir);
                Extract("WebView2Loader.dll", BinDir);
                AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
                {
                    var name = new AssemblyName(e.Name).Name + ".dll";
                    var p = Path.Combine(BinDir, name);
                    return File.Exists(p) ? Assembly.LoadFrom(p) : null;
                };
                SetDllDirectory(BinDir);
            }
            catch { }
        }

        static void Extract(string name, string dir)
        {
            var target = Path.Combine(dir, name);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (stream == null) return;
                if (File.Exists(target) && new FileInfo(target).Length == stream.Length) return;
                using (var fs = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.Read))
                    stream.CopyTo(fs);
            }
        }

        public static bool HealthOk()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/health");
                req.Timeout = 2500;
                req.ReadWriteTimeout = 2500;
                req.UserAgent = "aivestor-ly";
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var reader = new StreamReader(resp.GetResponseStream(), System.Text.Encoding.UTF8))
                    return reader.ReadToEnd().Contains("\"ok\":true");
            }
            catch { return false; }
        }

        public static void EnsureServices(Action<string> log)
        {
            if (HealthOk()) { log("平台已在线"); return; }
            log(ModeLabel == "本机" ? "正在连接本机服务…" : "正在连接" + ModeLabel + "服务器…");
            for (int i = 0; i < 12 && !HealthOk(); i++) Thread.Sleep(700);
            log(HealthOk() ? "平台已在线" : "无法连接服务器");
        }
    }

    class ServerSetupForm : Form
    {
        TextBox input;
        public string ServerUrl { get { return input.Text.Trim(); } }

        public ServerSetupForm(string initial = null)
        {
            Text = "连接投行 AI 服务器";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false;
            ClientSize = new Size(500, 220);
            BackColor = Color.White;

            var title = new Label
            {
                Text = "请输入服务器地址", Left = 24, Top = 20, Width = 450, Height = 28,
                Font = new Font("Microsoft YaHei UI", 14f, FontStyle.Bold), ForeColor = Color.FromArgb(16, 35, 63),
            };
            var desc = new Label
            {
                Text = Boot.ModeLabel == "公网"
                    ? "填写已部署的公网 HTTPS 地址，例如 https://aivestor.yourcompany.com"
                    : "填写运行服务端电脑的地址，例如 http://192.168.1.10:3000",
                Left = 24, Top = 54, Width = 450, Height = 42,
                Font = new Font("Microsoft YaHei UI", 9f), ForeColor = Color.FromArgb(110, 124, 145),
            };
            input = new TextBox
            {
                Left = 24, Top = 108, Width = 450, Height = 28,
                Font = new Font("Microsoft YaHei UI", 10f),
                Text = string.IsNullOrWhiteSpace(initial) ? "" : initial,
            };
            var ok = new Button
            {
                Text = "保存并连接", Left = 344, Top = 160, Width = 130, Height = 34,
                DialogResult = DialogResult.OK,
            };
            ok.Click += (s, e) =>
            {
                var value = input.Text.Trim().TrimEnd('/');
                if (!value.StartsWith("http://") && !value.StartsWith("https://")) value = "http://" + value;
                Uri uri;
                if (!Uri.TryCreate(value, UriKind.Absolute, out uri) || (uri.Scheme != "http" && uri.Scheme != "https"))
                {
                    MessageBox.Show("地址格式不正确，请填写完整服务器地址", "投行 AI", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    DialogResult = DialogResult.None;
                    return;
                }
                input.Text = value;
            };
            Controls.Add(title); Controls.Add(desc); Controls.Add(input); Controls.Add(ok);
            AcceptButton = ok;
        }
    }

    class MainForm : Form
    {
        WebView2 web;
        Label status;
        System.Windows.Forms.Timer timer;
        bool ready;

        public MainForm()
        {
            Text = "投行 AI 办公平台（" + Boot.ModeLabel + "）";
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96f, 96f);
            Width = 1440; Height = 900;
            StartPosition = FormStartPosition.CenterScreen;
            WindowState = FormWindowState.Maximized;
            MinimumSize = new Size(1024, 700);
            BackColor = Color.FromArgb(12, 18, 32);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { Icon = SystemIcons.Application; }

            web = new WebView2 { Dock = DockStyle.Fill, Visible = false };
            Controls.Add(web);

            status = new Label
            {
                Dock = DockStyle.Fill, ForeColor = Color.FromArgb(210, 220, 238),
                BackColor = Color.FromArgb(12, 18, 32), TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Microsoft YaHei UI", 11f), Text = "正在启动投行 AI 办公平台…",
            };
            Controls.Add(status);
            status.BringToFront();

            var menu = new MenuStrip { BackColor = Color.FromArgb(245, 247, 251) };
            var refresh = new ToolStripMenuItem("刷新");
            refresh.Click += (s, e) => { if (ready && web.CoreWebView2 != null) web.CoreWebView2.Reload(); };
            var browser = new ToolStripMenuItem("在浏览器打开");
            browser.Click += (s, e) => { try { Process.Start(Boot.BaseUrl + "/"); } catch { } };
            var server = new ToolStripMenuItem("服务器设置");
            server.Click += (s, e) =>
            {
                using (var form = new ServerSetupForm(Boot.BaseUrl))
                {
                    if (form.ShowDialog() != DialogResult.OK) return;
                    try
                    {
                        Boot.SetServerUrl(form.ServerUrl);
                        if (ready && web.CoreWebView2 != null) web.CoreWebView2.Navigate(Boot.BaseUrl + "/?client=desktop");
                        else Application.Restart();
                    }
                    catch (Exception ex)
                    {
                        MessageBox.Show("无法保存服务器地址：" + ex.Message, "投行 AI", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }
                }
            };
            var logout = new ToolStripMenuItem("清除登录状态");
            logout.Click += (s, e) =>
            {
                if (ready && web.CoreWebView2 != null)
                    web.CoreWebView2.ExecuteScriptAsync("localStorage.clear();document.cookie='';location.reload();");
            };
            menu.Items.Add(refresh); menu.Items.Add(browser); menu.Items.Add(server); menu.Items.Add(logout);
            MainMenuStrip = menu;
            Controls.Add(menu);

            Load += async (s, e) => await StartAsync();
        }

        async Task StartAsync()
        {
            status.Text = "检查平台服务…";
            var log = new Action<string>(m => { if (!IsDisposed) status.Text = m; });
            await Task.Run(() => Boot.EnsureServices(log));

            if (!Boot.HealthOk())
            {
                status.Text = "服务未就绪。\n" + (Boot.IsLocalServer
                    ? "请先双击 AivestorServer.exe 启动服务。\n" + Boot.AppRoot
                    : "无法连接 " + Boot.BaseUrl + "，请检查服务器地址与网络。");
                return;
            }

            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null,
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AivestorLY", Boot.WebViewFolder), null);
                await web.EnsureCoreWebView2Async(env);
                web.CoreWebView2.Settings.IsStatusBarEnabled = false;
                web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                web.CoreWebView2.Navigate(Boot.BaseUrl + "/?client=desktop");
                web.Visible = true;
                web.BringToFront();
                status.Visible = false;
                ready = true;
            }
            catch (Exception ex)
            {
                status.Text = "无法初始化内嵌浏览器（WebView2）：\n" + ex.Message + "\n\n将改用系统默认浏览器打开。";
                try { Process.Start(Boot.BaseUrl + "/"); } catch { }
            }
        }
    }
}
