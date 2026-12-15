const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');

router.post('/create-qr', paymentController.createQrSession);
router.get('/qr-status/:qrId', paymentController.checkQrStatus);
router.post('/verify-utr', paymentController.verifyUtr);
router.post('/create-order', paymentController.createOrder);
router.post('/verify', paymentController.verifyPayment);
router.post('/verify-redirect', paymentController.verifyRedirectPayment);
router.post('/razorpay-callback', paymentController.razorpayCallback);
router.get('/razorpay-callback', paymentController.razorpayCallback);
router.post('/webhook', paymentController.handleWebhook);

module.exports = router;
