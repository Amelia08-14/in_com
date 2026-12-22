// Envoi des notifications par e-mail (SMTP). Sans SMTP_HOST dans .env, rien n'est envoyé :
// les notifications restent visibles dans le CRM (cloche).
// .env : SMTP_HOST, SMTP_PORT (465 ou 587), SMTP_USER, SMTP_PASS, MAIL_FROM, SITE_URL,
//        NOTIFY_EMAIL_ROLES (rôles qui reçoivent aussi les e-mails, par défaut « admin,client »)
const nodemailer = require('nodemailer');

let transport = null;
function getTransport() {
  if (!process.env.SMTP_HOST) return null;
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

const emailRoles = () => (process.env.NOTIFY_EMAIL_ROLES || 'admin,client').split(',').map((r) => r.trim()).filter(Boolean);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Un e-mail court : le message de la notification et un bouton vers la bonne page du CRM
async function sendNotificationEmail(user, message, link) {
  const t = getTransport();
  if (!t || !user?.email || !emailRoles().includes(user.role)) return;
  const site = (process.env.SITE_URL || '').replace(/\/$/, '');
  const url = link ? `${site}${link}` : site;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#001042;max-width:520px">
    <p style="font-size:13px;color:#fd5816;letter-spacing:.08em;text-transform:uppercase;margin:0 0 12px">IN COMMUNICATION</p>
    <p>Bonjour ${esc(String(user.name || '').split(' ')[0])},</p>
    <p style="font-size:16px"><b>${esc(message)}</b></p>
    ${url ? `<p><a href="${esc(url)}" style="display:inline-block;background:#fd5816;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Ouvrir</a></p>` : ''}
    <p style="color:#667085;font-size:12px">Message automatique de la plateforme IN COM.</p></div>`;
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: user.email,
      subject: `IN COM · ${message}`.slice(0, 150),
      text: `${message}\n\n${url}`,
      html,
    });
  } catch (e) {
    console.error('E-mail non envoyé :', e.message);
  }
}

// Accès à l'espace client : identifiant et mot de passe temporaire (à changer à la première connexion).
// Renvoie true si l'e-mail est parti ; sans SMTP, l'équipe transmet l'accès affiché dans le dossier.
async function sendAccessEmail(user, password) {
  const t = getTransport();
  if (!t || !user?.email) return false;
  const site = (process.env.SITE_URL || '').replace(/\/$/, '');
  const login = `${site}/espace-client/connexion`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#001042;max-width:520px">
    <p style="font-size:13px;color:#fd5816;letter-spacing:.08em;text-transform:uppercase;margin:0 0 12px">IN COMMUNICATION</p>
    <p>Bonjour ${esc(String(user.name || '').split(' ')[0])},</p>
    <p>Bienvenue chez IN COMMUNICATION. Votre espace client est prêt : vous y suivez vos projets, validez vos contenus, retrouvez vos factures et déposez vos logos et documents.</p>
    <p style="background:#f4f6fb;border-radius:10px;padding:12px 16px">Identifiant : <b>${esc(user.email)}</b><br>Mot de passe temporaire : <b style="font-family:monospace;font-size:16px">${esc(password)}</b></p>
    <p>Vous choisirez votre propre mot de passe à la première connexion.</p>
    <p><a href="${esc(login)}" style="display:inline-block;background:#fd5816;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Ouvrir mon espace client</a></p>
    <p style="color:#667085;font-size:12px">Message automatique de la plateforme IN COM.</p></div>`;
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: user.email,
      subject: 'IN COM · Votre accès à l’espace client',
      text: `Bonjour,\n\nVotre espace client IN COMMUNICATION est prêt.\nIdentifiant : ${user.email}\nMot de passe temporaire : ${password}\n\nConnexion : ${login}\nVous choisirez votre propre mot de passe à la première connexion.`,
      html,
    });
    return true;
  } catch (e) {
    console.error('E-mail d’accès non envoyé :', e.message);
    return false;
  }
}

// Campagnes e-mailing : un e-mail complet (HTML déjà mis en page). Lève une erreur si l'envoi échoue,
// pour que la campagne la note et s'arrête après plusieurs échecs de suite.
const isEmailConfigured = () => !!process.env.SMTP_HOST;
async function sendRawEmail({ to, subject, html, text, replyTo, headers, attachments }) {
  const t = getTransport();
  if (!t) throw new Error('Aucune messagerie (SMTP) n’est configurée sur le serveur');
  await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html, text, replyTo, headers, attachments });
}

module.exports = { sendNotificationEmail, sendAccessEmail, isEmailConfigured, sendRawEmail };
