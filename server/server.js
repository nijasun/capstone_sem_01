import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import { User, Appointment, MedicalRecord, Prescription, Chat, Otp } from './models.js'

const {
  PORT = 5000,
  MONGO_URI = 'mongodb://127.0.0.1:27017/ai-healthcare',
  JWT_SECRET,
  ADMIN_EMAIL = '',
  ADMIN_PASSWORD,
  SMTP_HOST = 'smtp.gmail.com',
  SMTP_PORT = 465,
  SMTP_USER,
  SMTP_PASS,
  SMTP_FROM,
  GEMINI_API_KEY,
  GEMINI_MODEL = 'gemini-2.5-flash',
} = process.env

if (!JWT_SECRET) {
  console.error('Missing JWT_SECRET in server/.env')
  process.exit(1)
}

const app = express()
app.use(cors())
app.use(express.json({ limit: '100kb' }))

// Wraps async handlers so any error becomes a clean JSON response
const h = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(400).json({ message: e.message }))

const signToken = (user) => jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '7d' })
const publicUser = (u) => {
  const { password, __v, ...rest } = u.toObject()
  return rest
}

/* ---------- OTP by email ---------- */

const hashOtp = (otp) => crypto.createHash('sha256').update(otp + JWT_SECRET).digest('hex')

async function sendMail(to, subject, text) {
  if (!SMTP_USER || !SMTP_PASS) {
    // Development fallback: no email server configured, so print the message in the server terminal
    console.log(`\n[DEV - SMTP not configured] Email to ${to}\n${subject}\n${text}\n`)
    return
  }
  const { default: nodemailer } = await import('nodemailer')
  const transporter = nodemailer.createTransport({ host: SMTP_HOST, port: Number(SMTP_PORT), secure: Number(SMTP_PORT) === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } })
  await transporter.sendMail({ from: SMTP_FROM || SMTP_USER, to, subject, text })
}

async function sendOtp(email, purpose) {
  const recent = await Otp.findOne({ email, purpose, createdAt: { $gt: new Date(Date.now() - 60 * 1000) } })
  if (recent) throw new Error('Please wait a minute before requesting another OTP')
  const otp = String(crypto.randomInt(100000, 1000000))
  await Otp.deleteMany({ email, purpose })
  await Otp.create({ email, purpose, hash: hashOtp(otp), expiresAt: new Date(Date.now() + 10 * 60 * 1000) })
  await sendMail(email, 'Your AI Health Measurer verification code',
    `Your one-time code is ${otp}. It is valid for 10 minutes. If you did not request it, ignore this email.`)
}

// Valid for 10 minutes, 5 attempts, single use
async function checkOtp(email, purpose, otp) {
  const doc = await Otp.findOne({ email, purpose })
  if (!doc || doc.expiresAt < new Date()) throw new Error('OTP expired or not requested. Please request a new one')
  if (doc.attempts >= 5) { await doc.deleteOne(); throw new Error('Too many wrong attempts. Please request a new OTP') }
  if (!otp || hashOtp(String(otp).trim()) !== doc.hash) { doc.attempts += 1; await doc.save(); throw new Error('Invalid OTP') }
  await doc.deleteOne()
}

// Creates the fixed admin account from .env on first start. An existing password is never overwritten.
async function seedAdmin() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account was seeded')
  const email = ADMIN_EMAIL.toLowerCase()
  const existing = await User.findOne({ email })
  if (!existing) {
    await User.create({ name: 'Administrator', email, password: await bcrypt.hash(ADMIN_PASSWORD, 10), role: 'admin', approved: true })
    console.log(`Admin account created: ${email}`)
  } else if (existing.role !== 'admin' || existing.active === false) {
    existing.role = 'admin'; existing.approved = true; existing.active = true
    await existing.save()
    console.log(`Existing account promoted to admin: ${email}`)
  }
}

/* ---------- Authentication ---------- */

const isOwner = (email) => !!ADMIN_EMAIL && email.toLowerCase() === ADMIN_EMAIL.toLowerCase()

// Loads the user on every request, so role, approval and deactivation apply immediately
const auth = async (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '')
    const { id } = jwt.verify(token, JWT_SECRET)
    const user = await User.findById(id).select('-password')
    if (!user || user.active === false) throw new Error('no user')
    req.user = user
    next()
  } catch {
    res.status(401).json({ message: 'Please log in again' })
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Not allowed for your role' })

// Doctors can use doctor features only after an admin approves them
const doctorReady = (req, res, next) =>
  req.user.role !== 'doctor' || req.user.approved === true
    ? next()
    : res.status(403).json({ message: 'Your doctor account is awaiting admin approval' })

app.post('/api/auth/register', h(async (req, res) => {
  const { name, email, password, role, speciality } = req.body
  if (!name || !email || !password) return res.status(400).json({ message: 'Name, email and password are required' })
  if (password.length < 6) return res.status(400).json({ message: 'Password must be at least 6 characters' })
  if (await User.findOne({ email: email.toLowerCase() })) return res.status(409).json({ message: 'Email already registered' })

  // Only 'patient' or 'doctor' can be chosen at sign-up; admin comes only from ADMIN_EMAIL
  const finalRole = isOwner(email) ? 'admin' : role === 'doctor' ? 'doctor' : 'patient'
  if (finalRole === 'doctor' && !speciality) return res.status(400).json({ message: 'Doctors must enter a speciality' })
  const user = await User.create({
    name, email, password: await bcrypt.hash(password, 10), role: finalRole,
    speciality: finalRole === 'doctor' ? speciality : undefined,
    approved: finalRole !== 'doctor',
  })
  res.status(201).json({ token: signToken(user), user: publicUser(user) })
}))

app.post('/api/auth/login', h(async (req, res) => {
  const { email = '', password = '' } = req.body
  const user = await User.findOne({ email: email.toLowerCase() })
  if (!user || !(await bcrypt.compare(password, user.password)))
    return res.status(401).json({ message: 'Invalid email or password' })
  if (user.active === false) return res.status(403).json({ message: 'This account has been deactivated' })
  res.json({ token: signToken(user), user: publicUser(user) })
}))

app.get('/api/auth/me', auth, (req, res) => res.json(publicUser(req.user)))

// Only these fields can be changed from the profile / settings pages.
// For an admin account, changing personal details, email or password needs an OTP sent to the current email.
app.post('/api/auth/otp/request', auth, h(async (req, res) => {
  await sendOtp(req.user.email, 'profile')
  res.json({ message: 'OTP sent to your email' })
}))

app.put('/api/auth/me', auth, h(async (req, res) => {
  const allowed = ['name', 'age', 'gender', 'bloodGroup', 'settings', 'speciality']
  const update = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowed.includes(k)))

  if (req.user.role === 'admin') {
    const { email, newPassword, otp } = req.body
    const changesDetails = Object.keys(update).some((k) => k !== 'settings') || !!email || !!newPassword
    if (changesDetails) {
      await checkOtp(req.user.email, 'profile', otp)
      if (email) {
        const e = String(email).toLowerCase().trim()
        if (!/^\S+@\S+\.\S+$/.test(e)) throw new Error('Enter a valid email address')
        if (e !== req.user.email && (await User.findOne({ email: e }))) throw new Error('That email is already in use')
        update.email = e
      }
      if (newPassword) {
        if (newPassword.length < 6) throw new Error('Password must be at least 6 characters')
        update.password = await bcrypt.hash(newPassword, 10)
      }
    }
  }
  const user = await User.findByIdAndUpdate(req.user._id, update, { new: true, runValidators: true }).select('-password')
  res.json(publicUser(user))
}))

// Forgot password for any account: OTP to the registered email, then set a new password
app.post('/api/auth/forgot', h(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim()
  const user = await User.findOne({ email })
  if (user && user.active !== false) await sendOtp(email, 'reset')
  res.json({ message: 'If this email is registered, an OTP has been sent' })   // same answer either way
}))

app.post('/api/auth/reset', h(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim()
  const { otp, newPassword } = req.body
  if (!newPassword || newPassword.length < 6) throw new Error('Password must be at least 6 characters')
  await checkOtp(email, 'reset', otp)
  const user = await User.findOne({ email })
  if (!user) throw new Error('Account not found')
  user.password = await bcrypt.hash(newPassword, 10)
  await user.save()
  res.json({ message: 'Password updated. You can log in now' })
}))

/* ---------- Lookups ---------- */

// Any logged-in user can see the approved doctors (to book appointments)
app.get('/api/doctors', auth, h(async (req, res) =>
  res.json(await User.find({ role: 'doctor', approved: true, active: { $ne: false } }).select('name speciality').sort({ name: 1 }))))

// A doctor's patients are the people who have an appointment with that doctor
const patientIdsOf = (doctorId) => Appointment.distinct('user', { doctorUser: doctorId })

app.get('/api/doctor/patients', auth, requireRole('doctor'), doctorReady, h(async (req, res) =>
  res.json(await User.find({ _id: { $in: await patientIdsOf(req.user._id) } }).select('name age gender bloodGroup email').sort({ name: 1 }))))

/* ---------- CRUD with role-based authorization ---------- */

const clean = ({ _id, user, createdAt, updatedAt, __v, ...rest }) => rest

// Each resource describes who may see, create, change and delete what.
const crud = (Model, p) => {
  const router = express.Router()
  router.use(auth, doctorReady)

  router.get('/', h(async (req, res) =>
    res.json(await Model.find(await p.filter(req.user)).populate('user', 'name').sort({ createdAt: -1 }))))

  router.post('/', h(async (req, res) => {
    if (!p.canCreate(req.user)) return res.status(403).json({ message: 'Not allowed for your role' })
    res.status(201).json(await Model.create(await p.create(req.user, clean(req.body))))
  }))

  router.put('/:id', h(async (req, res) => {
    const doc = await Model.findOne({ _id: req.params.id, ...(await p.filter(req.user)) })
    if (!doc) return res.status(404).json({ message: 'Not found' })
    if (!p.canModify(req.user, doc, 'update')) return res.status(403).json({ message: 'Not allowed' })
    const saved = await Model.findByIdAndUpdate(doc._id, p.update(req.user, doc, clean(req.body)), { new: true, runValidators: true })
    res.json(saved)
  }))

  router.delete('/:id', h(async (req, res) => {
    const doc = await Model.findOne({ _id: req.params.id, ...(await p.filter(req.user)) })
    if (!doc) return res.status(404).json({ message: 'Not found' })
    if (!p.canModify(req.user, doc, 'delete')) return res.status(403).json({ message: 'Not allowed' })
    await doc.deleteOne()
    res.json({ message: 'Deleted' })
  }))

  return router
}

const mine = (u) => ({ user: u._id })
const isRole = (u, ...r) => r.includes(u.role)

app.use('/api/appointments', crud(Appointment, {
  // admin: all; doctor: appointments booked with them; patient: own
  filter: (u) => u.role === 'admin' ? {} : u.role === 'doctor' ? { doctorUser: u._id } : mine(u),
  canCreate: (u) => isRole(u, 'patient', 'admin'),
  create: async (u, b) => {
    if (b.doctorUser) {
      const d = await User.findOne({ _id: b.doctorUser, role: 'doctor', approved: true, active: { $ne: false } })
      if (!d) throw new Error('Please choose a valid doctor')
      b.doctor = d.name
      b.speciality = d.speciality
    } else delete b.doctorUser
    if (u.role === 'patient') b.status = 'Pending'
    return { ...b, user: u._id }
  },
  canModify: (u, d, action) => u.role === 'doctor' ? action === 'update' : true,
  update: (u, d, b) => {
    if (u.role === 'doctor') return { status: b.status }          // doctors can only change the status
    const { doctorUser, ...rest } = b
    if (d.doctorUser) { delete rest.doctor; delete rest.speciality } // the booked doctor cannot be swapped
    if (u.role === 'patient' && rest.status && rest.status !== d.status && !['Pending', 'Cancelled'].includes(rest.status))
      throw new Error('Patients can only set Pending or Cancelled')
    return rest
  },
}))

app.use('/api/records', crud(MedicalRecord, {
  // doctors can READ their patients' records but never change them
  filter: async (u) => u.role === 'admin' ? {} : u.role === 'doctor' ? { user: { $in: await patientIdsOf(u._id) } } : mine(u),
  canCreate: (u) => isRole(u, 'patient', 'admin'),
  create: async (u, b) => ({ ...b, user: u._id }),
  canModify: (u) => isRole(u, 'patient', 'admin'),
  update: (u, d, b) => b,
}))

app.use('/api/prescriptions', crud(Prescription, {
  // admin: all; doctor: the ones they wrote; patient: own (written by a doctor or self-reported)
  filter: (u) => u.role === 'admin' ? {} : u.role === 'doctor' ? { doctorUser: u._id } : mine(u),
  canCreate: () => true,
  create: async (u, b) => {
    const { patientId, ...rest } = b
    if (u.role !== 'doctor') return { ...rest, user: u._id }
    if (!patientId || !(await Appointment.exists({ user: patientId, doctorUser: u._id })))
      throw new Error('Please choose one of your patients')
    return { ...rest, user: patientId, doctorUser: u._id, prescribedBy: u.name }
  },
  // patients cannot edit or delete prescriptions written by a doctor
  canModify: (u, d) => (u.role === 'patient' ? !d.doctorUser : true),
  update: (u, d, b) => { const { patientId, doctorUser, ...rest } = b; return rest },
}))

/* ---------- Admin / owner: manage the whole app ---------- */

const admin = express.Router()
admin.use(auth, requireRole('admin'))

admin.get('/stats', h(async (req, res) => {
  const [users, doctors, pendingDoctors, appointments, records, prescriptions, chats] = await Promise.all([
    User.countDocuments(), User.countDocuments({ role: 'doctor' }), User.countDocuments({ role: 'doctor', approved: false }),
    Appointment.countDocuments(), MedicalRecord.countDocuments(), Prescription.countDocuments(), Chat.countDocuments()])
  res.json({ users, doctors, pendingDoctors, appointments, records, prescriptions, chats })
}))

admin.get('/users', h(async (req, res) => res.json(await User.find().select('-password').sort({ createdAt: -1 }))))

// The owner account (ADMIN_EMAIL) and your own account are protected from role / status changes and deletion
const guardTarget = async (req, res) => {
  const target = await User.findById(req.params.id)
  if (!target) { res.status(404).json({ message: 'User not found' }); return null }
  if (isOwner(target.email)) { res.status(403).json({ message: 'The owner account cannot be changed' }); return null }
  if (target._id.equals(req.user._id)) { res.status(403).json({ message: 'You cannot change your own account here' }); return null }
  return target
}

admin.put('/users/:id', h(async (req, res) => {
  const target = await guardTarget(req, res)
  if (!target) return
  const { role, approved, active } = req.body
  if (role !== undefined) {
    if (!['patient', 'doctor', 'admin'].includes(role)) return res.status(400).json({ message: 'Invalid role' })
    target.role = role
    if (role !== 'doctor') target.approved = true
  }
  if (approved !== undefined) target.approved = !!approved
  if (active !== undefined) target.active = !!active
  await target.save()
  res.json(publicUser(target))
}))

admin.delete('/users/:id', h(async (req, res) => {
  const target = await guardTarget(req, res)
  if (!target) return
  const id = target._id
  await Promise.all([
    Appointment.deleteMany({ user: id }), MedicalRecord.deleteMany({ user: id }),
    Prescription.deleteMany({ user: id }), Chat.deleteMany({ user: id }),
    Appointment.updateMany({ doctorUser: id }, { $unset: { doctorUser: 1 } }),
    Prescription.updateMany({ doctorUser: id }, { $unset: { doctorUser: 1 } }),
  ])
  await target.deleteOne()
  res.json({ message: 'User and their data deleted' })
}))

app.use('/api/admin', admin)

/* ---------- AI Health Assistant (Gemini) ---------- */

const SYSTEM_PROMPT =
  'You are a careful AI health information assistant. Give general, easy-to-understand health information ' +
  'and wellness suggestions based on what the user describes. You are not a doctor: never claim a diagnosis, ' +
  'and never give prescription drug doses. For serious or emergency symptoms (chest pain, trouble breathing, ' +
  'stroke signs, severe bleeding, suicidal thoughts) tell the user to seek emergency care immediately. ' +
  'Otherwise, suggest seeing a doctor when appropriate. Keep answers clear and under 250 words.'

// Chat history is private: even admins only see their own chats
app.get('/api/chat', auth, h(async (req, res) =>
  res.json(await Chat.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50))))

app.delete('/api/chat/:id', auth, h(async (req, res) => {
  const doc = await Chat.findOneAndDelete({ _id: req.params.id, user: req.user._id })
  doc ? res.json({ message: 'Deleted' }) : res.status(404).json({ message: 'Not found' })
}))

app.post('/api/chat', auth, h(async (req, res) => {
  const message = (req.body.message || '').trim()
  if (!message || message.length > 2000) return res.status(400).json({ message: 'Enter a message of up to 2000 characters' })
  if (!GEMINI_API_KEY) return res.status(500).json({ message: 'GEMINI_API_KEY is not set in server/.env' })

  // Include the last few exchanges so follow-up questions make sense
  const recent = (await Chat.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(4)).reverse()
  const contents = recent.flatMap((c) => [
    { role: 'user', parts: [{ text: c.question }] },
    { role: 'model', parts: [{ text: c.answer }] },
  ])
  contents.push({ role: 'user', parts: [{ text: message }] })

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents }),
  })
  const data = await r.json()
  if (!r.ok) return res.status(502).json({ message: data.error?.message || 'AI service error' })

  const answer = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || 'Sorry, I could not generate a response. Please rephrase and try again.'
  res.status(201).json(await Chat.create({ user: req.user._id, question: message, answer }))
}))

/* ---------- Start ---------- */

mongoose.connect(MONGO_URI)
  .then(async () => { await seedAdmin(); app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`)) })
  .catch((e) => { console.error('MongoDB connection failed:', e.message); process.exit(1) })
