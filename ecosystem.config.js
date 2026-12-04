// PM2 process configuration for ARL-Trans.
// Deploy: pm2 start ecosystem.config.js --env production
// Restart: pm2 restart all
module.exports = {
  apps: [
    {
      name: 'arl-dashboard',
      cwd: './dashboard',
      script: 'node_modules/.bin/next',
      args: 'start',
      env: {
        PORT: 3002,
        NODE_ENV: 'production',
      },
    },
    {
      // Worker runs with cwd=dashboard so process.cwd() in lib files resolves to dashboard/data/.
      // tsx is sourced from dashboard/node_modules since worker shares the monorepo node_modules.
      name: 'arl-worker',
      cwd: './dashboard',
      script: 'node_modules/.bin/tsx',
      // --env-file loads dashboard/.env.local so GOOGLE_CLIENT_ID, ANTHROPIC_API_KEY etc. are set.
      args: '--env-file=.env.local ../worker/index.ts',
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      name: 'arl-redact',
      cwd: './redact',
      script: './start.sh',
      interpreter: 'bash',
    },
  ],
}
