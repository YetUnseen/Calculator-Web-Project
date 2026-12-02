export default function handler(req, res) {
    // Only allow POST requests
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const { password } = req.body;

    // Check against the secure environment variable set in Vercel
    if (password && password === process.env.ADMIN_PASSWORD) {
        return res.status(200).json({ success: true, isAdmin: true });
    }

    return res.status(401).json({ success: false, error: 'Incorrect password' });
}
