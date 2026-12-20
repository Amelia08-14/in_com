// /api/emailing : campagnes e-mailing et modèles (direction, responsables communication et commercial).
// /api/emailing/unsubscribe : lien de désinscription, public (sans connexion).
const express = require('express');
const { allow } = require('../auth');
const { wrap, HttpError } = require('../util');
const S = require('../emailing/service');
const { cleanBlocks } = require('../emailing/blocks');
const { AUDIENCE_KEYS } = require('../emailing/audience');
const { site } = require('../emailing/layout');

const crm = express.Router();
crm.use(allow('responsable_communication', 'responsable_commercial'));
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const content = (b) => ({ subject: str(b?.subject, 200), blocks: cleanBlocks(b?.blocks || []) });

crm.get('/templates', wrap(async (req, res) => res.json(await S.listTemplates())));
crm.get('/templates/:id', wrap(async (req, res) => res.json(await S.getTemplate(req.params.id))));
crm.post('/templates', wrap(async (req, res) => {
  const b = req.body || {};
  res.json(await S.createTemplate({ name: str(b.name, 150), description: b.description === undefined ? undefined : str(b.description, 1000), subject: str(b.subject, 200), blocks: b.blocks ? cleanBlocks(b.blocks) : undefined, from_id: Number(b.from_id) || null }, req.user.id));
}));
crm.patch('/templates/:id', wrap(async (req, res) => {
  const b = req.body || {}; const p = {};
  if (b.name !== undefined) { p.name = str(b.name, 150); if (!p.name) throw new HttpError(400, 'Donnez un nom au modèle'); }
  if (b.description !== undefined) p.description = str(b.description, 1000) || null;
  if (b.subject !== undefined) { p.subject = str(b.subject, 200); if (!p.subject) throw new HttpError(400, 'Ajoutez un objet'); }
  if (b.blocks !== undefined) p.blocks = cleanBlocks(b.blocks);
  res.json(await S.updateTemplate(req.params.id, p, req.user.id));
}));
crm.post('/templates/:id/restore', wrap(async (req, res) => res.json(await S.restoreTemplate(req.params.id, req.user.id))));
crm.delete('/templates/:id', wrap(async (req, res) => { await S.deleteTemplate(req.params.id); res.json({ ok: true }); }));

crm.post('/preview', wrap(async (req, res) => res.json(S.preview(content(req.body)))));
crm.post('/test', wrap(async (req, res) => res.json(await S.sendTest(content(req.body), req.user))));

crm.get('/', wrap(async (req, res) => res.json(await S.listCampaigns())));
crm.post('/', wrap(async (req, res) => res.json(await S.createCampaign({ template_id: Number(req.body?.template_id) || null, name: req.body?.name }, req.user.id))));
crm.get('/:id', wrap(async (req, res) => res.json(await S.getCampaign(req.params.id))));
crm.patch('/:id', wrap(async (req, res) => {
  const b = req.body || {}; const p = {};
  if (b.name !== undefined) { p.name = str(b.name, 150); if (!p.name) throw new HttpError(400, 'Donnez un nom à la campagne'); }
  if (b.subject !== undefined) p.subject = str(b.subject, 200);
  if (b.blocks !== undefined) p.blocks = cleanBlocks(b.blocks);
  if (b.audiences !== undefined) p.audiences = [].concat(b.audiences).filter((a) => AUDIENCE_KEYS.includes(a));
  if (b.extra_emails !== undefined) p.extra_emails = str(b.extra_emails, 50000);
  if (b.excluded_emails !== undefined) p.excluded_emails = [].concat(b.excluded_emails).slice(0, 5000).map((e) => str(e, 160));
  res.json(await S.updateCampaign(req.params.id, p));
}));
crm.delete('/:id', wrap(async (req, res) => { await S.deleteCampaign(req.params.id); res.json({ ok: true }); }));
crm.get('/:id/recipients', wrap(async (req, res) => res.json(await S.campaignRecipients(req.params.id))));
crm.post('/:id/duplicate', wrap(async (req, res) => res.json(await S.duplicateCampaign(req.params.id, req.user.id))));
crm.post('/:id/send', wrap(async (req, res) => res.json(await S.startCampaign(req.params.id, req.user.id))));
crm.post('/:id/stop', wrap(async (req, res) => res.json(await S.stopCampaign(req.params.id, req.user.id))));
crm.post('/:id/resume', wrap(async (req, res) => res.json(await S.resumeCampaign(req.params.id))));

// Lien de désinscription (sans connexion)
const pub = express.Router();
const page = (title, text) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — IN COMMUNICATION</title></head>
<body style="margin:0;background:#F4F2EE;font-family:Helvetica,Arial,sans-serif;color:#2B3352;"><div style="max-width:520px;margin:64px auto;padding:32px;background:#fff;border-radius:18px;border:1px solid #E4E0D8;">
<p style="margin:0 0 8px;font-weight:bold;color:#001042;font-size:20px;">${title}</p><p style="margin:0 0 20px;line-height:1.6;">${text}</p>
<a href="${site()}" style="color:#fd5816;font-weight:bold;">in-com-dz.com</a></div></body></html>`;
pub.get('/unsubscribe', wrap(async (req, res) => {
  const ok = typeof req.query.e === 'string' && (await S.unsubscribe(req.query.e, String(req.query.t || '')));
  res.status(ok ? 200 : 400).type('html').send(ok
    ? page('Désinscription enregistrée', 'Vous ne recevrez plus nos e-mails d’information. Les messages liés à vos projets (accès, factures, contenus à valider) continuent de vous parvenir.')
    : page('Lien invalide', 'Ce lien de désinscription n’est pas valable. Répondez simplement à l’un de nos e-mails en écrivant « STOP ».'));
}));
// Désinscription en un clic depuis la messagerie (en-tête List-Unsubscribe-Post)
pub.post('/unsubscribe', express.urlencoded({ extended: false }), wrap(async (req, res) => {
  const ok = typeof req.query.e === 'string' && (await S.unsubscribe(req.query.e, String(req.query.t || '')));
  res.status(ok ? 200 : 400).json({ ok });
}));

module.exports = { crm, pub };
