import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
  createRequest,
  updateRequest,
  updateRequestStatus,
  getRequests,
  getRequestById,
  getActiveTechnicians,
  assignTechnician,
  addTechnicianProgress,
  getRequestHistory,
} from "../controllers/requestController.js";

const router = express.Router();

router.post("/", protect, authorize("INTAKE"), createRequest);

router.get(
  "/technicians",
  protect,
  authorize("COORDINATOR"),
  getActiveTechnicians,
);

router.get(
  "/",
  protect,
  authorize("INTAKE", "COORDINATOR", "TECHNICIAN"),
  getRequests,
);

router.get(
  "/:id",
  protect,
  authorize("INTAKE", "COORDINATOR", "TECHNICIAN"),
  getRequestById,
);

router.patch("/:id", protect, authorize("INTAKE"), updateRequest);

router.patch(
  "/:id/status",
  protect,
  authorize("INTAKE", "COORDINATOR", "TECHNICIAN"),
  updateRequestStatus,
);

router.patch(
  "/:id/assign",
  protect,
  authorize("COORDINATOR"),
  assignTechnician,
);

router.post(
  "/:id/progress",
  protect,
  authorize("TECHNICIAN"),
  addTechnicianProgress,
);

router.get(
  '/:id/history',
  protect,
  authorize('INTAKE', 'COORDINATOR', 'TECHNICIAN'),
  getRequestHistory,
);

export default router;
