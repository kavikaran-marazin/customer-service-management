import express from 'express';
import { login } from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';

const router = express.Router();

router.post('/login', login);

router.get('/profile', protect, (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Authenticated successfully',
    user: req.user,
  });
});

router.get(
  '/coordinator-test',
  protect,
  authorize('COORDINATOR'),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: 'Coordinator access granted',
    });
  },
);

export default router;