import User from '../models/User.js';

/**
 * Get all users (admin only)
 * GET /api/users
 */
export const getAllUsers = async (req, res) => {
  try {
    const users = await User.find()
      .select('-__v')
      .sort({ createdAt: -1 });

    res.json({
      users: users.map(user => ({
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role,
        createdAt: user.createdAt
      }))
    });
  } catch (error) {
    console.error('Get all users error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch users' 
    });
  }
};

/**
 * Update user role (admin only)
 * PATCH /api/users/:id/role
 */
export const updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    // Validate role
    const validRoles = ['admin', 'clubManager', 'member'];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({ 
        error: 'Invalid role. Must be one of: admin, clubManager, member' 
      });
    }

    // Prevent admin from changing their own role
    if (id === req.user.userId.toString()) {
      return res.status(403).json({ 
        error: 'Cannot change your own role' 
      });
    }

    // Find and update user
    const user = await User.findById(id);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    user.role = role;
    user.updatedAt = new Date();
    await user.save();

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role,
        updatedAt: user.updatedAt
      }
    });
  } catch (error) {
    console.error('Update user role error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to update user role' 
    });
  }
};

/**
 * Get current user profile
 * GET /api/users/profile
 */
export const getUserProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-__v');
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role,
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch user profile' 
    });
  }
};
