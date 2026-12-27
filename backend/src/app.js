import express from 'express';
import cors from 'cors';
import customerRoutes from './routes/customerRoutes.js';
import requestRoutes from './routes/requestRoutes.js';

import authRoutes from './routes/authRoutes.js';

const app = express();

app.locals.clock = () => new Date();
app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/requests', requestRoutes);

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Customer Service Management API is running',
  });
});

export default app;