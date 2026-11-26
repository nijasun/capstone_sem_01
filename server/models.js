import mongoose from 'mongoose'

const { Schema, model } = mongoose
const owner = { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }
const opts = { timestamps: true }

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['patient', 'doctor', 'admin'], default: 'patient' },
  speciality: String,
  approved: { type: Boolean, default: true },   // doctors start as false until an admin approves
  active: { type: Boolean, default: true },     // admin can deactivate an account
  age: Number,
  gender: String,
  bloodGroup: String,
  settings: {
    reminders: { type: Boolean, default: true },
    appointmentNotifications: { type: Boolean, default: true },
    emailNotifications: { type: Boolean, default: false },
  },
}, opts))

export const Appointment = model('Appointment', new Schema({
  user: owner,
  doctorUser: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  doctor: { type: String, required: true, trim: true },
  speciality: { type: String, trim: true },
  date: { type: String, required: true },
  time: String,
  status: { type: String, enum: ['Pending', 'Confirmed', 'Cancelled', 'Completed'], default: 'Pending' },
}, opts))

export const MedicalRecord = model('MedicalRecord', new Schema({
  user: owner,
  title: { type: String, required: true, trim: true },
  date: { type: String, required: true },
  bloodPressure: String,
  heartRate: Number,
  weight: Number,
  height: Number,
}, opts))

export const Prescription = model('Prescription', new Schema({
  user: owner,
  doctorUser: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  medicine: { type: String, required: true, trim: true },
  dosage: String,
  frequency: String,
  duration: String,
  prescribedBy: String,
}, opts))

export const Chat = model('Chat', new Schema({
  user: owner,
  question: { type: String, required: true },
  answer: { type: String, required: true },
}, opts))

export const Otp = model('Otp', new Schema({
  email: { type: String, required: true, lowercase: true, index: true },
  purpose: { type: String, required: true },          // 'profile' or 'reset'
  hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },   // MongoDB deletes it automatically
}, { timestamps: true }))
