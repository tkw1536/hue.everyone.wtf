import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

function getGitSha(): string {
  if (process.env.GITHUB_SHA) {
    return process.env.GITHUB_SHA.slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

const buildTime = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const gitSha = getGitSha();
const githubRepo = process.env.GITHUB_REPOSITORY
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}`
  : 'https://github.com/tkw1536/hue.everyone.wtf';

export default defineConfig({
  plugins: [tailwindcss()],
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
    __GIT_SHA__: JSON.stringify(gitSha),
    __GITHUB_REPO__: JSON.stringify(githubRepo),
  },
});
