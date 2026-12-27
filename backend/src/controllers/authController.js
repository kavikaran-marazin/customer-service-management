import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { db } from "../prisma/db.ts";

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await db.orm.public.User.where({
      email: normalizedEmail,
    }).first();

    if (!user || !user.is_active) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const staff = await db.orm.public.Staff.where({
      user_id: user.user_id,
    }).first();

    if (!staff || !staff.is_active) {
      return res.status(403).json({
        success: false,
        message: "Staff account is inactive or unavailable",
      });
    }

    const token = jwt.sign(
      {
        userId: user.user_id,
        staffId: staff.staff_id,
        role: staff.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "8h" },
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      staff: {
        staffId: staff.staff_id,
        staffRef: staff.staff_ref,
        role: staff.role,
      },
    });
    
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
