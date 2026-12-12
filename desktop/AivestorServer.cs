using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("AivestorServer")]
[assembly: System.Reflection.AssemblyProduct("投行 AI 办公平台 服务端")]
[assembly: System.Reflection.AssemblyVersion("2.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("2.0.0.0")]

namespace AivestorServer
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new ServerForm());
        }
    }

    class ServerForm : Form
    {
        const string BaseUrl = "http://127.0.0.1:3000";
        const int PgPort = 5432;
        const int WebPort = 3000;

        static readonly string AppRoot = Path.GetDirectoryName(Application.ExecutablePath);
        static readonly string DataRoot = Path.Combine(AppRoot, "data");
        static readonly string PgData = Path.Combine(DataRoot, "pgdata");
        static readonly string LogDir = Path.Combine(DataRoot, "logs");
        static readonly string RunDir = Path.Combine(DataRoot, "run");
        static readonly string PgBin = Path.Combine(AppRoot, @".toolchain\pg\pgsql\bin");
        static readonly string SchemaFile = Path.Combine(AppRoot, @"db\schema-clean.sql");

        Label status;
        Button openBtn;
        Button startBtn;
        Button stopBtn;
        TextBox detail;

        public ServerForm()
        {
            Text = "投行 AI 办公平台 · 服务端";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(660, 390);
            MinimumSize = new Size(660, 390);
            BackColor = Color.FromArgb(247, 249, 252);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            var title = new Label
            {
                Text = "投行 AI 办公平台 服务端", Left = 24, Top = 20, Width = 600, Height = 34,
                Font = new Font("Microsoft YaHei UI", 16f, FontStyle.Bold), ForeColor = Color.FromArgb(16, 35, 63),
            };
            status = new Label
            {
                Text = "正在检查服务…", Left = 26, Top = 64, Width = 600, Height = 26,
                Font = new Font("Microsoft YaHei UI", 10f), ForeColor = Color.FromArgb(70, 90, 116),
            };
            detail = new TextBox
            {
                Left = 24, Top = 100, Width = 612, Height = 190, Multiline = true, ReadOnly = true,
                ScrollBars = ScrollBars.Vertical, BorderStyle = BorderStyle.FixedSingle,
                BackColor = Color.White, Font = new Font("Consolas", 9f),
            };
            openBtn = MakeButton("打开平台", 24, 312, 140);
            startBtn = MakeButton("启动服务", 178, 312, 140);
            stopBtn = MakeButton("停止服务", 332, 312, 140);
            var folderBtn = MakeButton("打开数据目录", 486, 312, 150);
            openBtn.Click += (s, e) => OpenBrowser();
            startBtn.Click += async (s, e) => await StartAllAsync();
            stopBtn.Click += async (s, e) => await StopAllAsync();
            folderBtn.Click += (s, e) => { try { Directory.CreateDirectory(DataRoot); Process.Start(DataRoot); } catch { } };

            Controls.Add(title); Controls.Add(status); Controls.Add(detail);
            Controls.Add(openBtn); Controls.Add(startBtn); Controls.Add(stopBtn); Controls.Add(folderBtn);
            Load += async (s, e) => await StartAllAsync();
        }

        Button MakeButton(string text, int left, int top, int width)
        {
            return new Button
            {
                Text = text, Left = left, Top = top, Width = width, Height = 38,
                FlatStyle = FlatStyle.Flat, BackColor = Color.White,
                ForeColor = Color.FromArgb(30, 55, 85), Font = new Font("Microsoft YaHei UI", 9.5f),
            };
        }

        void Log(string text)
        {
            if (IsDisposed) return;
            if (InvokeRequired) { BeginInvoke(new Action<string>(Log), text); return; }
            detail.AppendText(DateTime.Now.ToString("HH:mm:ss") + "  " + text + Environment.NewLine);
            status.Text = text;
        }

        static bool PortOpen(int port)
        {
            try
            {
                using (var c = new TcpClient())
                {
                    var ar = c.BeginConnect("127.0.0.1", port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(900)) return false;
                    c.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        static bool HealthOk()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/health");
                req.Timeout = 2500;
                req.ReadWriteTimeout = 2500;
                req.UserAgent = "aivestor-server";
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    var body = reader.ReadToEnd();
                    return body.Contains("\"ok\":true") && body.Contains("\"edition\":\"portable\"");
                }
            }
            catch { return false; }
        }

        async Task StartAllAsync()
        {
            startBtn.Enabled = false;
            status.Text = "正在启动服务…";
            try { await Task.Run(() => StartAll()); }
            catch (Exception ex) { Log("启动失败：" + ex.Message); WriteInstallLog("error", ex.ToString()); }
            startBtn.Enabled = true;
            openBtn.Enabled = HealthOk();
            if (HealthOk()) Log("平台已就绪：" + BaseUrl);
        }

        void StartAll()
        {
            Directory.CreateDirectory(DataRoot);
            Directory.CreateDirectory(LogDir);
            Directory.CreateDirectory(RunDir);
            if (HealthOk()) { Log("平台已在线"); return; }
            if (PortOpen(WebPort))
                throw new Exception("端口 3000 已被其他程序占用，请先关闭开发服务或其他版本的投行服务，再启动本清洁版。");

            if (!File.Exists(Path.Combine(PgBin, "pg_ctl.exe")))
                throw new Exception("缺少 PostgreSQL 运行库：" + PgBin);

            if (!File.Exists(Path.Combine(PgData, "PG_VERSION")))
                InitDatabase();
            else
                StartPostgres();

            if (!PortOpen(WebPort))
                StartNode();

            for (int i = 0; i < 30 && !HealthOk(); i++) Thread.Sleep(600);
            if (!HealthOk()) throw new Exception("服务未就绪，请查看日志：" + LogDir);
        }

        void InitDatabase()
        {
            Log("首次运行：初始化本地数据库（约 10–30 秒）…");
            if (!File.Exists(SchemaFile))
                throw new Exception("缺少数据库结构文件：" + SchemaFile);
            if (PortOpen(PgPort))
                throw new Exception("端口 5432 已被其他 PostgreSQL 占用，请先关闭开发库或其他版本的数据库，再启动本清洁版。");

            Directory.CreateDirectory(PgData);
            var initdb = Path.Combine(PgBin, "initdb.exe");
            var output = RunCapture(initdb,
                "-D \"" + PgData + "\" -U postgres -A trust --encoding=UTF8 --locale=C", 60000);
            WriteInstallLog("initdb", output);

            StartPostgres();

            var psql = Path.Combine(PgBin, "psql.exe");
            var createdb = Path.Combine(PgBin, "createdb.exe");
            var exists = RunCapture(psql,
                "-h 127.0.0.1 -p " + PgPort + " -U postgres -d postgres -tAc \"SELECT 1 FROM pg_database WHERE datname='oa'\"", 30000).Trim();
            if (exists != "1")
            {
                Log("创建数据库 oa…");
                output = RunCapture(createdb, "-h 127.0.0.1 -p " + PgPort + " -U postgres -E UTF8 oa", 30000);
                WriteInstallLog("createdb", output);
            }

            Log("导入清洁数据库结构与管理员账号…");
            output = RunCapture(psql,
                "-h 127.0.0.1 -p " + PgPort + " -U postgres -d oa -v ON_ERROR_STOP=1 -f \"" + SchemaFile + "\"", 120000);
            WriteInstallLog("schema", output);

            var envFile = Path.Combine(AppRoot, ".env");
            if (!File.Exists(envFile))
            {
                File.WriteAllText(envFile,
                    "# 投行 AI 办公平台（便携清洁版）\r\n" +
                    "DATABASE_URL=postgres://postgres:postgres@127.0.0.1:" + PgPort + "/oa\r\n" +
                    "PORT=" + WebPort + "\r\n" +
                    "SESSION_DAYS=30\r\n",
                    new UTF8Encoding(false));
            }
            Log("数据库初始化完成");
        }

        void StartPostgres()
        {
            if (PortOpen(PgPort))
            {
                if (OwnPgRunning()) return;
                throw new Exception("端口 5432 已被其他 PostgreSQL 占用，请先关闭开发库或其他版本的数据库，再启动本清洁版。");
            }
            Log("启动数据库（端口 " + PgPort + "）…");
            var pgctl = Path.Combine(PgBin, "pg_ctl.exe");
            var exit = RunNoCapture(pgctl,
                "-D \"" + PgData + "\" -l \"" + Path.Combine(LogDir, "postgres.log") + "\" -o \"-p " + PgPort + "\" start", 30000);
            WriteInstallLog("pg_ctl", "exit=" + exit);
            WaitPort(PgPort, 15000);
        }

        static bool OwnPgRunning()
        {
            try
            {
                if (!File.Exists(Path.Combine(PgData, "PG_VERSION"))) return false;
                var pgctl = Path.Combine(PgBin, "pg_ctl.exe");
                RunCapture(pgctl, "status -D \"" + PgData + "\"", 10000);
                return true;
            }
            catch { return false; }
        }

        void StartNode()
        {
            Log("启动应用服务（端口 " + WebPort + "）…");
            var node = Path.Combine(AppRoot, "node.exe");
            if (!File.Exists(node)) throw new Exception("缺少 Node 运行时：" + node);

            var psi = new ProcessStartInfo(node, "server.js")
            {
                WorkingDirectory = AppRoot,
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            var p = new Process { StartInfo = psi };
            p.StartInfo.EnvironmentVariables["AIVESTOR_EDITION"] = "portable";
            var writer = new StreamWriter(Path.Combine(LogDir, "server.log"), true) { AutoFlush = true };
            p.OutputDataReceived += (s, e) => { if (e.Data != null) writer.WriteLine(e.Data); };
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) writer.WriteLine(e.Data); };
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            File.WriteAllText(Path.Combine(RunDir, "node.pid"), p.Id.ToString());
            WaitPort(WebPort, 20000);
        }

        void WaitPort(int port, int ms)
        {
            var end = DateTime.Now.AddMilliseconds(ms);
            while (DateTime.Now < end)
            {
                if (PortOpen(port)) return;
                Thread.Sleep(300);
            }
        }

        static int RunNoCapture(string exe, string args, int timeoutMs)
        {
            var psi = new ProcessStartInfo(exe, args)
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = false,
                RedirectStandardError = false,
            };
            var p = Process.Start(psi);
            if (!p.WaitForExit(timeoutMs))
            {
                try { p.Kill(); } catch { }
                throw new Exception("命令超时：" + Path.GetFileName(exe));
            }
            if (p.ExitCode != 0)
                throw new Exception(Path.GetFileName(exe) + " 退出码 " + p.ExitCode);
            return p.ExitCode;
        }

        static string RunCapture(string exe, string args, int timeoutMs)
        {
            var psi = new ProcessStartInfo(exe, args)
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            psi.EnvironmentVariables["PGCLIENTENCODING"] = "UTF8";
            var p = new Process { StartInfo = psi };
            var output = new StringBuilder();
            p.OutputDataReceived += (s, e) => { if (e.Data != null) output.AppendLine(e.Data); };
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) output.AppendLine(e.Data); };
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            if (!p.WaitForExit(timeoutMs))
            {
                try { p.Kill(); } catch { }
                throw new Exception("命令超时：" + Path.GetFileName(exe));
            }
            p.WaitForExit();
            if (p.ExitCode != 0)
                throw new Exception(Path.GetFileName(exe) + " 退出码 " + p.ExitCode + "：" + output.ToString().Trim());
            return output.ToString();
        }

        void WriteInstallLog(string name, string text)
        {
            try
            {
                File.AppendAllText(Path.Combine(LogDir, "install.log"),
                    "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + name + Environment.NewLine + text + Environment.NewLine,
                    new UTF8Encoding(false));
            }
            catch { }
        }

        async Task StopAllAsync()
        {
            stopBtn.Enabled = false;
            status.Text = "正在停止服务…";
            await Task.Run(() => StopAll());
            stopBtn.Enabled = true;
            openBtn.Enabled = HealthOk();
        }

        void StopAll()
        {
            try
            {
                var pidFile = Path.Combine(RunDir, "node.pid");
                if (File.Exists(pidFile))
                {
                    int pid;
                    if (int.TryParse(File.ReadAllText(pidFile).Trim(), out pid))
                    {
                        try { Process.GetProcessById(pid).Kill(); Log("已停止应用服务"); } catch { }
                    }
                    try { File.Delete(pidFile); } catch { }
                }
            }
            catch { }

            try
            {
                var pgctl = Path.Combine(PgBin, "pg_ctl.exe");
                if (File.Exists(pgctl) && Directory.Exists(PgData))
                {
                    RunCapture(pgctl, "-D \"" + PgData + "\" stop -m fast", 15000);
                    Log("已停止数据库");
                }
            }
            catch (Exception ex) { Log("停止数据库：" + ex.Message); }
        }

        void OpenBrowser()
        {
            try { Process.Start(BaseUrl + "/"); } catch { }
        }
    }
}
