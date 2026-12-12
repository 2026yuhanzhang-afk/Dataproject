module.exports = {
  apps: [
    {
      name: "aivestor",
      script: "server.js",
      cwd: "/opt/aivestor",
      exec_mode: "fork",
      instances: 1,
      node_args: "--max-old-space-size=768",
      max_memory_restart: "1G",
      autorestart: true,
      max_restarts: 20,
      restart_delay: 3000,
      env: { NODE_ENV: "production" },
      error_file: "/opt/aivestor/logs/pm2-error.log",
      out_file: "/opt/aivestor/logs/pm2-out.log",
      time: true,
    },
  ],
};
