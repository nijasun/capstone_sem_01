
import './App.css'
import { useState, useEffect, useCallback } from 'react'

/* ---------- API helper (adds the login token to every request) ---------- */

const api = async (path, method = 'GET', body) => {
  const token = localStorage.getItem('token')
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && token) {
    localStorage.removeItem('token')
    window.location.reload()
  }
  if (!res.ok) throw new Error(data.message || 'Something went wrong')
  return data
}

const STATUSES = ['Pending', 'Confirmed', 'Cancelled', 'Completed']

/* ---------- Field definitions ---------- */

const RECORD_FIELDS = [
  { name: 'title', label: 'Title', required: true },
  { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'bloodPressure', label: 'Blood Pressure', placeholder: '120/80', unit: 'mmHg' },
  { name: 'heartRate', label: 'Heart Rate', type: 'number', unit: 'BPM' },
  { name: 'weight', label: 'Weight', type: 'number', unit: 'kg' },
  { name: 'height', label: 'Height', type: 'number', unit: 'cm' },
]

const PRESCRIPTION_FIELDS = [
  { name: 'medicine', label: 'Medicine', required: true },
  { name: 'dosage', label: 'Dosage', placeholder: '500 mg' },
  { name: 'frequency', label: 'Frequency', placeholder: '2 times a day' },
  { name: 'duration', label: 'Duration', placeholder: '5 days' },
  { name: 'prescribedBy', label: 'Prescribed by' },
]

const APPOINTMENT_SHOW = [
  { name: 'speciality', label: 'Speciality' },
  { name: 'date', label: 'Date' },
  { name: 'time', label: 'Time' },
  { name: 'status', label: 'Status' },
]

const NAV = {
  patient: [['dashboard', 'Dashboard'], ['profile', 'Profile'], ['settings', 'Settings'], ['appointments', 'Appointments'], ['records', 'Medical Records'], ['prescriptions', 'Prescriptions'], ['assistant', 'AI Health Assistant']],
  doctor: [['dashboard', 'Dashboard'], ['profile', 'Profile'], ['settings', 'Settings'], ['appointments', 'Appointments'], ['patients', 'My Patients'], ['prescriptions', 'Prescriptions'], ['assistant', 'AI Health Assistant']],
  admin: [['dashboard', 'Dashboard'], ['users', 'Users'], ['profile', 'Profile'], ['settings', 'Settings'], ['appointments', 'Appointments'], ['records', 'Medical Records'], ['prescriptions', 'Prescriptions'], ['assistant', 'AI Health Assistant']],
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')

/* ---------- Login / Register screen ---------- */

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login')   // login | register | forgot
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'patient', speciality: '', otp: '', newPassword: '' })
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [otpSent, setOtpSent] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setInfo('')
    try {
      if (mode === 'forgot') {
        if (!otpSent) {
          await api('/auth/forgot', 'POST', { email: form.email })
          setOtpSent(true)
          setInfo('If this email is registered, an OTP has been sent. Enter it below with your new password.')
        } else {
          await api('/auth/reset', 'POST', { email: form.email, otp: form.otp, newPassword: form.newPassword })
          setMode('login'); setOtpSent(false); setInfo('Password updated. Please log in.')
        }
        return
      }
      const data = await api(`/auth/${mode}`, 'POST', form)
      localStorage.setItem('token', data.token)
      onAuth(data.user)
    } catch (err) {
      setError(err.message)
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const switchTo = (m) => { setMode(m); setError(''); setInfo(''); setOtpSent(false) }

  return (
    <div className="auth-wrap">
      <h1>AI Health Measurer</h1>
      <form className="info-box auth-box" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Login' : mode === 'register' ? 'Create account' : 'Reset password'}</h2>
        {mode === 'register' && <input placeholder="Full name" value={form.name} onChange={set('name')} required />}
        <input type="email" placeholder="Email" value={form.email} onChange={set('email')} required />
        {mode !== 'forgot' && <input type="password" placeholder="Password (min 6 characters)" value={form.password} onChange={set('password')} required />}
        {mode === 'forgot' && otpSent && (
          <>
            <input placeholder="6-digit OTP from your email" value={form.otp} onChange={set('otp')} required />
            <input type="password" placeholder="New password (min 6 characters)" value={form.newPassword} onChange={set('newPassword')} required />
          </>
        )}
        {mode === 'register' && (
          <>
            <select value={form.role} onChange={set('role')}>
              <option value="patient">I am a patient</option>
              <option value="doctor">I am a doctor</option>
            </select>
            {form.role === 'doctor' && (
              <>
                <input placeholder="Speciality (e.g. Cardiology)" value={form.speciality} onChange={set('speciality')} required />
                <p className="hint-text">Doctor accounts must be approved by the admin before they can be used.</p>
              </>
            )}
          </>
        )}
        {info && <p className="hint-text">{info}</p>}
        {error && <p className="error-text">{error}</p>}
        <button className="action-button" type="submit">
          {mode === 'login' ? 'Login' : mode === 'register' ? 'Register' : otpSent ? 'Reset password' : 'Send OTP'}
        </button>
        {mode === 'login' && <p className="switch-link" onClick={() => switchTo('forgot')}>Forgot password?</p>}
        <p className="switch-link" onClick={() => switchTo(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'New here? Create an account' : mode === 'register' ? 'Already have an account? Login' : 'Back to login'}
        </p>
      </form>
    </div>
  )
}

/* ---------- Reusable list + add / edit / delete section ---------- */
// Renders the same cards your static pages used (appointment-card, record-card, prescription-card)

const opt = (o) => (typeof o === 'string' ? { value: o, label: o } : o)

function CrudSection({ endpoint, fields, show, editFields, cardClass, titleField, addLabel, ownerLabel,
  canAdd = true, canEdit = () => true, canDelete = () => true }) {
  const [items, setItems] = useState([])
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setItems(await api(endpoint)) } catch (e) { setError(e.message) }
  }, [endpoint])

  useEffect(() => { load() }, [load])

  const save = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await (form._id ? api(`${endpoint}/${form._id}`, 'PUT', form) : api(endpoint, 'POST', form))
      setForm(null)
      load()
    } catch (err) { setError(err.message) }
  }

  const remove = async (id) => {
    if (!window.confirm('Delete this entry?')) return
    try { await api(`${endpoint}/${id}`, 'DELETE'); load() } catch (err) { setError(err.message) }
  }

  const shown = show || fields.filter((f) => f.name !== titleField)
  const formFields = form?._id ? (editFields || fields.filter((f) => !f.createOnly)) : fields

  return (
    <>
      {error && <p className="error-text">{error}</p>}

      {items.length === 0 && !form && <p>Nothing here yet.</p>}

      {items.map((item) => (
        <div className={cardClass} key={item._id}>
          <h3>{item[titleField]}</h3>
          {ownerLabel && item.user?.name && <p><strong>{ownerLabel}:</strong> {item.user.name}</p>}
          {shown.filter((f) => item[f.name] !== undefined && item[f.name] !== '').map((f) => (
            <p key={f.name}><strong>{f.label}:</strong> {item[f.name]} {f.unit || ''}</p>
          ))}
          {canEdit(item) && <button className="action-button small" onClick={() => setForm({ ...item, user: undefined })}>Edit</button>}
          {canDelete(item) && <button className="action-button small danger" onClick={() => remove(item._id)}>Delete</button>}
        </div>
      ))}

      {form ? (
        <form className="info-box crud-form" onSubmit={save}>
          {formFields.map((f) => (
            <label key={f.name}>
              {f.label}
              {f.type === 'select' ? (
                <select
                  required={f.required}
                  value={form[f.name] ?? (f.required ? '' : opt(f.options[0]).value)}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                >
                  {f.required && <option value="">Select...</option>}
                  {f.options.map((o) => <option key={opt(o).value} value={opt(o).value}>{opt(o).label}</option>)}
                </select>
              ) : (
                <input
                  type={f.type || 'text'}
                  placeholder={f.placeholder}
                  required={f.required}
                  value={form[f.name] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                />
              )}
            </label>
          ))}
          <button className="action-button" type="submit">Save</button>
          <button className="action-button danger" type="button" onClick={() => setForm(null)}>Cancel</button>
        </form>
      ) : (
        canAdd && <button className="action-button" onClick={() => setForm({})}>{addLabel}</button>
      )}
    </>
  )
}

/* ---------- Doctor: patients with read-only records ---------- */

function MyPatients() {
  const [patients, setPatients] = useState([])
  const [records, setRecords] = useState([])
  const [openId, setOpenId] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/doctor/patients').then(setPatients).catch((e) => setError(e.message))
    api('/records').then(setRecords).catch(() => {})
  }, [])

  return (
    <>
      {error && <p className="error-text">{error}</p>}
      {patients.length === 0 && <p>No patients yet. Patients appear here after they book an appointment with you.</p>}
      {patients.map((p) => (
        <div className="record-card" key={p._id}>
          <h3>{p.name}</h3>
          <p><strong>Age:</strong> {p.age || '--'} &nbsp; <strong>Gender:</strong> {p.gender || '--'} &nbsp; <strong>Blood Group:</strong> {p.bloodGroup || '--'}</p>
          <button className="action-button small" onClick={() => setOpenId(openId === p._id ? null : p._id)}>
            {openId === p._id ? 'Hide records' : 'View records'}
          </button>
          {openId === p._id && (
            records.filter((r) => r.user?._id === p._id).length === 0
              ? <p>No records saved by this patient.</p>
              : records.filter((r) => r.user?._id === p._id).map((r) => (
                <p key={r._id}>
                  <strong>{r.title}</strong> ({r.date}) — BP {r.bloodPressure || '--'}, HR {r.heartRate || '--'} BPM, {r.weight || '--'} kg, {r.height || '--'} cm
                </p>
              ))
          )}
        </div>
      ))}
    </>
  )
}

/* ---------- Admin: manage all users ---------- */

function UsersAdmin({ me }) {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setUsers(await api('/admin/users')) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const change = async (id, body) => {
    setError('')
    try { await api(`/admin/users/${id}`, 'PUT', body); load() } catch (e) { setError(e.message) }
  }
  const remove = async (u) => {
    if (!window.confirm(`Delete ${u.name} and ALL their data? This cannot be undone.`)) return
    setError('')
    try { await api(`/admin/users/${u._id}`, 'DELETE'); load() } catch (e) { setError(e.message) }
  }

  return (
    <>
      {error && <p className="error-text">{error}</p>}
      {users.map((u) => (
        <div className="appointment-card" key={u._id}>
          <h3>{u.name} {u._id === me._id && '(you)'}</h3>
          <p><strong>Email:</strong> {u.email}</p>
          <p>
            <strong>Role:</strong> {cap(u.role)}
            {u.role === 'doctor' && <> &nbsp; <strong>Speciality:</strong> {u.speciality || '--'} &nbsp; <strong>Approval:</strong> {u.approved ? 'Approved' : 'Waiting'}</>}
            &nbsp; <strong>Status:</strong> {u.active === false ? 'Deactivated' : 'Active'}
          </p>
          {u._id !== me._id && (
            <>
              {u.role === 'doctor' && !u.approved && <button className="action-button small" onClick={() => change(u._id, { approved: true })}>Approve doctor</button>}
              <select className="role-select" value={u.role} onChange={(e) => change(u._id, { role: e.target.value })}>
                <option value="patient">Patient</option><option value="doctor">Doctor</option><option value="admin">Admin</option>
              </select>
              <button className="action-button small" onClick={() => change(u._id, { active: u.active === false })}>
                {u.active === false ? 'Activate' : 'Deactivate'}
              </button>
              <button className="action-button small danger" onClick={() => remove(u)}>Delete</button>
            </>
          )}
        </div>
      ))}
    </>
  )
}

/* ---------- Main app ---------- */

function App() {

  const [page, setPage] = useState("dashboard")
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(!!localStorage.getItem('token'))

  // Dashboard / profile / settings / assistant state
  const [latest, setLatest] = useState(null)
  const [summary, setSummary] = useState(null)
  const [doctors, setDoctors] = useState([])
  const [myPatients, setMyPatients] = useState([])
  const [editing, setEditing] = useState(false)
  const [profile, setProfile] = useState({})
  const [settings, setSettings] = useState({})
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [asking, setAsking] = useState(false)
  const [chats, setChats] = useState([])

  // Restore the session if a token is already saved
  useEffect(() => {
    if (!localStorage.getItem('token')) return
    api('/auth/me').then(setUser).catch(() => {}).finally(() => setChecking(false))
  }, [])

  useEffect(() => { if (user) setSettings(user.settings || {}) }, [user])

  const role = user?.role
  const ready = user && (role !== 'doctor' || user.approved)

  // Dashboard data depends on the role
  useEffect(() => {
    if (!ready || page !== 'dashboard') return
    if (role === 'patient') api('/records').then((list) => setLatest(list.find((r) => r.user?._id === user._id) || null)).catch(() => {})
    if (role === 'doctor') Promise.all([api('/appointments'), api('/doctor/patients')]).then(([a, p]) => setSummary({ appts: a, patients: p.length })).catch(() => {})
    if (role === 'admin') {
      api('/admin/stats').then(setSummary).catch(() => {})
      api('/records').then((list) => setLatest(list.find((r) => r.user?._id === user._id) || null)).catch(() => {})
    }
  }, [ready, page, role, user])

  // Lists used by the appointment and prescription forms
  useEffect(() => {
    if (!ready) return
    if (page === 'appointments' && role !== 'doctor') api('/doctors').then(setDoctors).catch(() => {})
    if (page === 'prescriptions' && role === 'doctor') api('/doctor/patients').then(setMyPatients).catch(() => {})
  }, [ready, page, role])

  // Chat history
  useEffect(() => {
    if (!ready || page !== 'assistant') return
    api('/chat').then(setChats).catch(() => {})
  }, [ready, page])

  const logout = () => { localStorage.removeItem('token'); setUser(null); setPage('dashboard') }

  const saveProfile = async () => {
    try {
      setUser(await api('/auth/me', 'PUT', profile))
      setEditing(false)
      setNotice('')
    } catch (e) { setNotice(e.message) }
  }

  const sendProfileOtp = async () => {
    try { const r = await api('/auth/otp/request', 'POST'); setNotice(r.message) } catch (e) { setNotice(e.message) }
  }

  const saveSettings = async () => {
    try { setUser(await api('/auth/me', 'PUT', { settings })); setNotice('Settings saved') }
    catch (e) { setNotice(e.message) }
  }

  const askAssistant = async () => {
    if (!message.trim()) return
    setAsking(true)
    setNotice('')
    try {
      const chat = await api('/chat', 'POST', { message })
      setChats([chat, ...chats])
      setMessage('')
    } catch (e) { setNotice(e.message) }
    setAsking(false)
  }

  const deleteChat = async (id) => {
    await api(`/chat/${id}`, 'DELETE')
    setChats(chats.filter((c) => c._id !== id))
  }

  const goTo = (p) => { setPage(p); setNotice(''); setEditing(false) }

  if (checking) return <p style={{ padding: 40, color: 'white' }}>Loading...</p>
  if (!user) return <AuthScreen onAuth={setUser} />

  if (!ready) {
    return (
      <div className="auth-wrap">
        <h1>AI Health Measurer</h1>
        <div className="info-box auth-box">
          <h2>Waiting for approval</h2>
          <p>Hello Dr. {user.name}. Your doctor account has been created, but an administrator must approve it before you can use the doctor features.</p>
          <button className="action-button" onClick={logout}>Logout</button>
        </div>
      </div>
    )
  }

  const bmi = latest?.weight && latest?.height ? (latest.weight / (latest.height / 100) ** 2).toFixed(1) : '--'
  const doctorOptions = doctors.map((d) => ({ value: d._id, label: `${d.name} (${d.speciality || 'General'})` }))

  const bookFields = [
    { name: 'doctorUser', label: 'Doctor', type: 'select', options: doctorOptions, required: true, createOnly: true },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'time', label: 'Time', type: 'time' },
    { name: 'status', label: 'Status', type: 'select', options: role === 'admin' ? STATUSES : ['Pending', 'Cancelled'] },
  ]
  const doctorRxFields = [
    { name: 'patientId', label: 'Patient', type: 'select', options: myPatients.map((p) => ({ value: p._id, label: p.name })), required: true, createOnly: true },
    ...PRESCRIPTION_FIELDS.filter((f) => f.name !== 'prescribedBy'),
  ]

  return (
    <>
      <div>

        <hr />

        <header>
          <h1>AI Health Measurer</h1>
          <div className="header-user">
            <span>{user.name} ({cap(role)})</span>
            <button className="action-button small" onClick={logout}>Logout</button>
          </div>
        </header>

        <hr />

        <aside className="sidebar">
          <nav>
            {NAV[role].map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={() => goTo(id)}>{label}</a>
            ))}
          </nav>
        </aside>


        {/* Main Content */}

        <main>

          {/* Dashboard */}

          {page === "dashboard" && (
            <div id="dashboard">

              <h2>Dashboard</h2>

              {role === 'patient' && (
                <>
                  <p>
                    Welcome {user.name}, to your AI Health Measurer dashboard.
                    {!latest && ' Add a medical record to see your latest vitals here.'}
                  </p>
                  <div className="dashboard-cards">
                    <div className="card"><h3>Heart Rate</h3><p>{latest?.heartRate ? `${latest.heartRate} BPM` : '--'}</p></div>
                    <div className="card"><h3>Blood Pressure</h3><p>{latest?.bloodPressure ? `${latest.bloodPressure} mmHg` : '--'}</p></div>
                    <div className="card"><h3>Weight</h3><p>{latest?.weight ? `${latest.weight} kg` : '--'}</p></div>
                    <div className="card"><h3>BMI</h3><p>{bmi}</p></div>
                  </div>
                </>
              )}

              {role === 'doctor' && (
                <>
                  <p>Welcome Dr. {user.name}. Here is an overview of your appointments.</p>
                  <div className="dashboard-cards">
                    <div className="card"><h3>My Patients</h3><p>{summary?.patients ?? '--'}</p></div>
                    <div className="card"><h3>Pending</h3><p>{summary ? summary.appts.filter((a) => a.status === 'Pending').length : '--'}</p></div>
                    <div className="card"><h3>Confirmed</h3><p>{summary ? summary.appts.filter((a) => a.status === 'Confirmed').length : '--'}</p></div>
                    <div className="card"><h3>Completed</h3><p>{summary ? summary.appts.filter((a) => a.status === 'Completed').length : '--'}</p></div>
                  </div>
                </>
              )}

              {role === 'admin' && (
                <>
                  <p>Welcome {user.name}. This is the overview of the whole application.</p>
                  <div className="dashboard-cards">
                    <div className="card"><h3>Users</h3><p>{summary?.users ?? '--'}</p></div>
                    <div className="card"><h3>Doctors</h3><p>{summary?.doctors ?? '--'}</p></div>
                    <div className="card"><h3>Awaiting approval</h3><p>{summary?.pendingDoctors ?? '--'}</p></div>
                    <div className="card"><h3>Appointments</h3><p>{summary?.appointments ?? '--'}</p></div>
                    <div className="card"><h3>Medical Records</h3><p>{summary?.records ?? '--'}</p></div>
                    <div className="card"><h3>Prescriptions</h3><p>{summary?.prescriptions ?? '--'}</p></div>
                    <div className="card"><h3>AI Chats</h3><p>{summary?.chats ?? '--'}</p></div>
                  </div>
                </>
              )}

            </div>
          )}


          {/* Users (admin) */}

          {page === "users" && role === 'admin' && (
            <div id="users">
              <h2>Users</h2>
              <p>Approve doctors, change roles, deactivate or delete accounts. The owner account cannot be changed.</p>
              <UsersAdmin me={user} />
            </div>
          )}


          {/* My Patients (doctor) */}

          {page === "patients" && role === 'doctor' && (
            <div id="patients">
              <h2>My Patients</h2>
              <MyPatients />
            </div>
          )}


          {/* Profile */}

          {page === "profile" && (
            <div id="profile">

              <h2>Profile</h2>

              {editing ? (
                <div className="info-box crud-form">
                  <label>Name<input value={profile.name || ''} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
                  <label>Age<input type="number" value={profile.age ?? ''} onChange={(e) => setProfile({ ...profile, age: e.target.value })} /></label>
                  <label>Gender
                    <select value={profile.gender || ''} onChange={(e) => setProfile({ ...profile, gender: e.target.value })}>
                      <option value="">Select</option><option>Male</option><option>Female</option><option>Other</option>
                    </select>
                  </label>
                  <label>Blood Group<input value={profile.bloodGroup || ''} onChange={(e) => setProfile({ ...profile, bloodGroup: e.target.value })} /></label>
                  {role === 'doctor' && <label>Speciality<input value={profile.speciality || ''} onChange={(e) => setProfile({ ...profile, speciality: e.target.value })} /></label>}
                  {role === 'admin' && (
                    <>
                      <label>New email (optional)<input type="email" value={profile.email || ''} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></label>
                      <label>New password (optional)<input type="password" value={profile.newPassword || ''} onChange={(e) => setProfile({ ...profile, newPassword: e.target.value })} /></label>
                      <p className="hint-text">Changing admin details needs an OTP sent to your current email.</p>
                      <button className="action-button small" type="button" onClick={sendProfileOtp}>Send OTP to my email</button>
                      <label>OTP<input value={profile.otp || ''} onChange={(e) => setProfile({ ...profile, otp: e.target.value })} /></label>
                    </>
                  )}
                  <button className="action-button" onClick={saveProfile}>Save</button>
                  <button className="action-button danger" onClick={() => setEditing(false)}>Cancel</button>
                </div>
              ) : (
                <>
                  <div className="info-box">
                    <p><strong>Name:</strong> {user.name}</p>
                    <p><strong>Age:</strong> {user.age || '--'}</p>
                    <p><strong>Gender:</strong> {user.gender || '--'}</p>
                    <p><strong>Blood Group:</strong> {user.bloodGroup || '--'}</p>
                    {role === 'doctor' && <p><strong>Speciality:</strong> {user.speciality || '--'}</p>}
                    <p><strong>Email:</strong> {user.email}</p>
                    <p><strong>Role:</strong> {cap(user.role)}</p>
                  </div>

                  <button className="action-button" onClick={() => { setProfile({ name: user.name, age: user.age, gender: user.gender, bloodGroup: user.bloodGroup, speciality: user.speciality, ...(role === 'admin' ? { email: '', newPassword: '', otp: '' } : {}) }); setEditing(true); setNotice('') }}>
                    Edit Profile
                  </button>
                </>
              )}

              {notice && <p className="error-text">{notice}</p>}

            </div>
          )}


          {/* Settings */}

          {page === "settings" && (
            <div id="settings">

              <h2>Settings</h2>

              <div className="settings-list">

                <label>
                  <input type="checkbox" checked={!!settings.reminders} onChange={(e) => setSettings({ ...settings, reminders: e.target.checked })} />
                  Enable health reminders
                </label>

                <label>
                  <input type="checkbox" checked={!!settings.appointmentNotifications} onChange={(e) => setSettings({ ...settings, appointmentNotifications: e.target.checked })} />
                  Appointment notifications
                </label>

                <label>
                  <input type="checkbox" checked={!!settings.emailNotifications} onChange={(e) => setSettings({ ...settings, emailNotifications: e.target.checked })} />
                  Email notifications
                </label>

              </div>

              <button className="action-button" onClick={saveSettings}>
                Save Settings
              </button>

              {notice && <p>{notice}</p>}

            </div>
          )}


          {/* Appointments */}

          {page === "appointments" && (
            <div id="appointments">

              <h2>Appointments</h2>

              {role !== 'doctor' && doctors.length === 0 && <p className="hint-text">No approved doctors are available yet. An admin must approve a doctor account first.</p>}

              <CrudSection
                endpoint="/appointments"
                fields={role === 'doctor' ? [{ name: 'status', label: 'Status', type: 'select', options: STATUSES }] : bookFields}
                show={APPOINTMENT_SHOW}
                cardClass="appointment-card"
                titleField="doctor"
                addLabel="Book New Appointment"
                ownerLabel={role !== 'patient' ? 'Patient' : undefined}
                canAdd={role !== 'doctor'}
                canDelete={() => role !== 'doctor'}
              />

            </div>
          )}


          {/* Medical Records */}

          {page === "records" && (
            <div id="records">

              <h2>Medical Records</h2>

              <CrudSection
                endpoint="/records"
                fields={RECORD_FIELDS}
                cardClass="record-card"
                titleField="title"
                addLabel="Add Medical Record"
                ownerLabel={role === 'admin' ? 'Patient' : undefined}
              />

            </div>
          )}


          {/* Prescriptions */}

          {page === "prescriptions" && (
            <div id="prescriptions">

              <h2>Prescriptions</h2>

              <CrudSection
                endpoint="/prescriptions"
                fields={role === 'doctor' ? doctorRxFields : PRESCRIPTION_FIELDS}
                show={PRESCRIPTION_FIELDS.filter((f) => f.name !== 'medicine')}
                cardClass="prescription-card"
                titleField="medicine"
                addLabel={role === 'doctor' ? 'Write Prescription' : 'Add Prescription'}
                ownerLabel={role !== 'patient' ? 'Patient' : undefined}
                canEdit={(item) => role !== 'patient' || !item.doctorUser}
                canDelete={(item) => role !== 'patient' || !item.doctorUser}
              />

            </div>
          )}


          {/* AI Health Assistant */}

          {page === "assistant" && (
            <div id="assistant">

              <h2>AI Health Assistant</h2>

              <p className="assistant-description">
                The AI Health Assistant is designed to provide general
                health-related information based on the symptoms and
                information provided by the user. It can help users
                understand common health concerns, provide general
                wellness suggestions, and guide them toward appropriate
                healthcare resources. This assistant is intended for
                informational purposes only and does not replace a
                qualified medical professional or professional medical
                diagnosis.
              </p>

              <div className="assistant-box">

                <h3>How are you feeling today?</h3>

                <textarea
                  placeholder="Describe your symptoms here..."
                  rows="6"
                  value={message}
                  maxLength={2000}
                  onChange={(e) => setMessage(e.target.value)}
                ></textarea>

                <button className="action-button" onClick={askAssistant} disabled={asking}>
                  {asking ? 'Analyzing...' : 'Analyze Symptoms'}
                </button>

                {notice && <p className="error-text">{notice}</p>}

              </div>

              {chats.map((c) => (
                <div className="record-card chat-item" key={c._id}>
                  <p><strong>You:</strong> {c.question}</p>
                  <p className="chat-answer"><strong>AI:</strong> {c.answer}</p>
                  <button className="action-button small danger" onClick={() => deleteChat(c._id)}>Delete</button>
                </div>
              ))}

            </div>
          )}

        </main>


        {/* Footer */}

        <footer className="footer-links">

          <p>
            @ 2026 AI HealthCare System. All rights reserved
          </p>

          <div>
            <a href="">About</a>
            <a href="">Contact</a>
            <a href="">Privacy Policy</a>
            <a href="">Terms & Conditions</a>
          </div>

        </footer>

      </div>
    </>
  )
}

export default App
