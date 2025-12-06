/**
 * Role-based authorization middleware
 * Checks if authenticated user has one of the allowed roles
 * Must be used after authMiddleware
 * 
 * @param {Array<String>} allowedRoles - Array of allowed roles (e.g., ['admin', 'clubManager'])
 * @returns {Function} Express middleware function
 */
const roleMiddleware = (allowedRoles) => {
  return (req, res, next) => {
    try {
      // Check if user is authenticated (should be set by authMiddleware)
      if (!req.user) {
        return res.status(401).json({ 
          error: 'Authentication required' 
        });
      }

      // Check if user has required role
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ 
          error: 'Access denied. Insufficient permissions.' 
        });
      }

      next();
    } catch (error) {
      console.error('Role middleware error:', error);
      return res.status(500).json({ 
        error: 'Authorization check failed' 
      });
    }
  };
};

export default roleMiddleware;
