// catchAsync.js - wraps async route handlers
module.exports = (fn) => (req, res, next) => fn(req, res, next).catch(next);
