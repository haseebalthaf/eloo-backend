const express = require('express');
const {
  getAllUsers,
  getUserById,
  updateUserRole,
  getRoleDetails,
  getRoleStats,
  deleteUser,
} = require('../controllers/roleController');
const { authorize } = require('../middleware/roleAuth');

const router = express.Router();

// All role routes require admin role
router.use(authorize('admin'));

// Get all users
router.get('/users', getAllUsers);

// Get role details and permissions
router.get('/details', getRoleDetails);

// Get role statistics
router.get('/stats', getRoleStats);

// Get user by ID
router.get('/users/:id', getUserById);

// Update user role
router.put('/users/:id/role', updateUserRole);

// Delete user
router.delete('/users/:id', deleteUser);

module.exports = router;
