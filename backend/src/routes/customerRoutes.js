import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
  createCustomer,
  addServiceLocation,
  updateServiceLocation,
  getCustomers,
  getCustomerById,
  updateCustomer,
  updateCustomerStatus,
  deleteCustomer,
} from "../controllers/customerController.js";

const router = express.Router();

router.post("/", protect, authorize("INTAKE", "COORDINATOR"), createCustomer);

router.post(
  "/:id/locations",
  protect,
  authorize("INTAKE", "COORDINATOR"),
  addServiceLocation,
);

router.put(
  "/:id/locations/:locationId",
  protect,
  authorize("INTAKE", "COORDINATOR"),
  updateServiceLocation,
);

router.get("/", protect, authorize("INTAKE", "COORDINATOR"), getCustomers);

router.get(
  "/:id",
  protect,
  authorize("INTAKE", "COORDINATOR"),
  getCustomerById,
);

router.put("/:id", protect, authorize("INTAKE", "COORDINATOR"), updateCustomer);

router.patch(
  "/:id/status",
  protect,
  authorize("INTAKE", "COORDINATOR"),
  updateCustomerStatus,
);

router.delete(
  "/:id",
  protect,
  authorize("INTAKE", "COORDINATOR"),
  deleteCustomer,
);

export default router;
