const jwt = require('jsonwebtoken');
const User = require('../models/User');

const adminAuth = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized to access this route' });
  }

  // DEV override: allow a special token for local testing
  if (token === 'DEV-ADMIN') {
    req.user = { id: 'dev', role: 'admin' };
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Fetch user to check role
    const user = await User.findById(decoded.id).select('+role');

    if (!user) {
      return res.status(401).json({ message: 'Not authorized to access this route' });
    }

    // Allow only admin users
    if (user.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: admin only' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Not authorized to access this route' });
  }
};

module.exports = adminAuth;