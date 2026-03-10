const User = require("../models/User");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const nodemailer = require("nodemailer");

// Generate JWT Token
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
};

exports.register = async (req, res, next) => {
  try {
    const { username, email, password, gender } = req.body;

    // Validate email & password
    if (!email || !password || !username || !gender) {
      return res
        .status(400)
        .json({
          message: "Please provide an email, username, gender and password",
        });
    }

    if (!["male", "female"].includes(String(gender).toLowerCase())) {
      return res.status(400).json({ message: "Please provide a valid gender" });
    }

    // Check for existing user
    let user = await User.findOne({ $or: [{ email }, { username }] });
    if (user) {
      return res.status(400).json({ message: "User already exists" });
    }

    // Create user
    user = await User.create({
      username,
      email,
      gender: String(gender).toLowerCase(),
      password,
    });

    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        gender: user.gender || "male",
        role: user.role,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.login = async (req, res, next) => {
  try {
    const { username, password } = req.body;

    // Validate email & password
    if (!username || !password) {
      return res
        .status(400)
        .json({ message: "Please provide a username and password" });
    }

    // Check for user
    const user = await User.findOne({ username }).select("+password");

    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Check if password matches
    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = generateToken(user._id);

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        gender: user.gender || "male",
        role: user.role,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).lean();

    res.status(200).json({
      success: true,
      data: user
        ? {
            ...user,
            gender: user.gender || "male",
          }
        : null,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Please provide an email" });
    }

    // Find user by email
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: "No user with that email found" });
    }

    // Generate password reset token
    const resetToken = user.generatePasswordResetToken();
    await user.save({ validateBeforeSave: false });

    // Create reset URL
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;

    // Email message
    const message = `You requested a password reset. Click the link below to reset your password:\n\n${resetUrl}\n\nThis link expires in 10 minutes.\n\nIf you didn't request this, please ignore this email.`;

    try {
      // Check if email credentials are configured
      if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
        console.log("Password reset token generated:", resetToken);
        console.log("Reset URL:", resetUrl);

        return res.status(200).json({
          success: true,
          message: "Password reset email would be sent (email not configured)",
          token: resetToken,
        });
      }

      const transporter = nodemailer.createTransport({
        host: process.env.EMAIL_HOST || "smtp.ethereal.email",
        port: 587,
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASSWORD,
        },
      });

      const info = await transporter.sendMail({
        from: '"e-Loo Support" <support@e-loo.com>',
        to: user.email,
        subject: "Password Reset Request",
        text: message,
      });

      console.log("---------------------------------------------------");
      console.log("📧 Email sent! Preview it here:");
      console.log(nodemailer.getTestMessageUrl(info));
      console.log("---------------------------------------------------");

      res.status(200).json({
        success: true,
        message: "Email sent (Check server terminal for preview link)",
      });
    } catch (err) {
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save({ validateBeforeSave: false });

      console.error("Email error:", err);
      return res.status(500).json({
        message: "Error sending email. Please try again later.",
      });
    }
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const { password } = req.body;
    const { token } = req.params;

    if (!password || !token) {
      return res
        .status(400)
        .json({ message: "Please provide a password and token" });
    }

    const resetToken = token;
    const passwordResetToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    const user = await User.findOne({
      passwordResetToken,
      passwordResetExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res
        .status(400)
        .json({ message: "Invalid or expired reset token" });
    }

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    const authToken = generateToken(user._id);

    res.status(200).json({
      success: true,
      message: "Password reset successful",
      token: authToken,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        gender: user.gender || "male",
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
};
