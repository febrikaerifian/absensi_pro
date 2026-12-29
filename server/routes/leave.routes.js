const router = require('express').Router();
const controller = require('../controllers/leave.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/', controller.listMyLeaves);
router.post('/', controller.createLeave);
router.delete('/:id', controller.cancelLeave);

module.exports = router;
