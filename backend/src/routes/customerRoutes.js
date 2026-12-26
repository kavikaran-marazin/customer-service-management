import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';
import {
  createCustomer,
  addServiceLocation,
} from '../controllers/customerController.js';

const router = express.Router();

router.post(
  '/',
  protect,
  authorize('INTAKE', 'COORDINATOR'),
  createCustomer,
);

router.post(
  '/:id/locations',
  protect,
  authorize('INTAKE', 'COORDINATOR'),
  addServiceLocation,
);

export default router;