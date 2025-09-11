import { Router } from 'express';
import {
  getUserProfile,
  updateUserProfile,
  getUserStats
} from '../../controllers/user';

const router = Router();

// Handle requests to /api/user/ without userId
router.get('/', (req, res) => {
  res.status(400).json({ 
    success: false, 
    error: 'User ID is required. Please provide a userId in the URL path.' 
  });
});

// Get user profile
router.get('/:userId', getUserProfile);

// Update user profile
router.put('/:userId', updateUserProfile);

// Get user statistics
router.get('/:userId/stats', getUserStats);

export default router;
