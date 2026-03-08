const User = require("../models/User");

// Get all users (admin only)
exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await User.find().select('-password -passwordResetToken -passwordResetExpires');
    
    res.status(200).json({
      success: true,
      count: users.length,
      users,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Get user by ID (admin only)
exports.getUserById = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select('-password -passwordResetToken -passwordResetExpires');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.status(200).json({
      success: true,
      user,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Update user role (admin only)
exports.updateUserRole = async (req, res, next) => {
  try {
    const { role } = req.body;
    const userId = req.params.id;

    // Validate role
    const validRoles = ['user', 'cleaning-staff', 'admin'];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({
        message: `Invalid role. Must be one of: ${validRoles.join(', ')}`,
      });
    }

    // Prevent self-role change to non-admin
    if (req.user._id.toString() === userId && role !== 'admin') {
      return res.status(400).json({
        message: 'Cannot remove your own admin role',
      });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { role },
      { new: true, runValidators: true }
    ).select('-password -passwordResetToken -passwordResetExpires');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.status(200).json({
      success: true,
      message: `User role updated to ${role}`,
      user,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Get role details and permissions (for frontend)
exports.getRoleDetails = async (req, res, next) => {
  try {
    const roles = {
      user: {
        name: 'Normal User',
        description: 'Can view facilities and book cleaning services',
        permissions: ['view_facilities', 'book_service', 'view_profile'],
      },
      'cleaning-staff': {
        name: 'Cleaning Staff',
        description: 'Can view and manage cleaning assignments',
        permissions: ['view_facilities', 'view_assignments', 'update_status', 'view_profile'],
      },
      admin: {
        name: 'Administrator',
        description: 'Full access to manage all users and system settings',
        permissions: ['manage_users', 'manage_roles', 'view_all_facilities', 'view_all_bookings', 'system_settings'],
      },
    };

    res.status(200).json({
      success: true,
      roles,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Get role stats (admin only)
exports.getRoleStats = async (req, res, next) => {
  try {
    const stats = await User.aggregate([
      {
        $group: {
          _id: '$role',
          count: { $sum: 1 },
        },
      },
      {
        $project: {
          role: '$_id',
          count: 1,
          _id: 0,
        },
      },
    ]);

    const totalUsers = await User.countDocuments();

    res.status(200).json({
      success: true,
      totalUsers,
      stats,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Delete user (admin only)
exports.deleteUser = async (req, res, next) => {
  try {
    const userId = req.params.id;

    // Prevent self-deletion
    if (req.user._id.toString() === userId) {
      return res.status(400).json({
        message: 'Cannot delete your own account',
      });
    }

    const user = await User.findByIdAndDelete(userId);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.status(200).json({
      success: true,
      message: 'User deleted successfully',
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
