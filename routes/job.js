const express = require('express');
const {
  getJobs,
  createJob,
  updateJob,
  acceptJob,
  completeJob,
  resetJob,
  deleteJob
} = require('../controllers/jobController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router
  .route('/')
  .get(getJobs)
  .post(authorize('admin'), createJob);

router
  .route('/:id')
  .put(authorize('admin'), updateJob)
  .delete(authorize('admin'), deleteJob);

router.put('/:id/accept', authorize('cleaning-staff', 'staff'), acceptJob);
router.put('/:id/complete', authorize('cleaning-staff', 'staff'), completeJob);
router.put('/:id/reset', authorize('admin'), resetJob);

// Backward-compatible aliases
router.put('/accept/:id', authorize('cleaning-staff', 'staff'), acceptJob);
router.put('/complete/:id', authorize('cleaning-staff', 'staff'), completeJob);
router.put('/reset/:id', authorize('admin'), resetJob);

module.exports = router;