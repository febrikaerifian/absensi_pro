const router = require('express').Router();
const controller = require('../controllers/attendance.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/hari-ini', controller.getTodayRecord);
router.post('/masuk', controller.checkIn);
router.post('/pulang', controller.checkOut);

module.exports = router;
