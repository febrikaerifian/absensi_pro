const router = require('express').Router();
const { getSettings, publicBranding } = require('../config/settings');

router.get('/branding', async (req, res, next) => {
  try {
    const settings = await getSettings();
    res.setHeader('Cache-Control', 'no-cache');
    res.json(publicBranding(settings));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
