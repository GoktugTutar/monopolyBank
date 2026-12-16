// A Vercel frontend deployment does not start the standalone game server.
if (process.env.VERCEL) {
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (!configured) {
    console.error('Deployment stopped: NEXT_PUBLIC_SOCKET_URL must point to the deployed HTTPS Socket.IO backend. See DEPLOYMENT.md.');
    process.exit(1);
  }
  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:' || url.username || url.password ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) {
      throw new Error('A public HTTPS backend URL is required.');
    }
  } catch {
    console.error('Deployment stopped: NEXT_PUBLIC_SOCKET_URL must be a valid public HTTPS backend URL. See DEPLOYMENT.md.');
    process.exit(1);
  }
}
