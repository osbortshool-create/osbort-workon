const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

function normalizeContactValue(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return value === undefined || value === null ? null : value;
}

function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);
}

function getUpdatedPassword(update) {
  if (!update || typeof update !== 'object') return null;
  if (typeof update.password === 'string') {
    return { container: update, value: update.password };
  }
  if (update.$set && typeof update.$set.password === 'string') {
    return { container: update.$set, value: update.$set.password };
  }
  return null;
}

async function hashUpdatedPassword(update) {
  const password = getUpdatedPassword(update);
  if (password && password.value && !isBcryptHash(password.value)) {
    password.container.password = await bcrypt.hash(password.value, 10);
  }
}

const archivedSessionSchema = new mongoose.Schema({
  sessionName: String,
  className: String,
  promoted: { type: Boolean, default: false },
  promotionDate: Date
}, { _id: false });

const studentSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  studentID: { type: String, default: null },
  password: { type: String, required: true },
  gender: String,
  dateOfBirth: Date,
  parentPhone: { type: String, default: null },
  parentEmail: { type: String, default: null },
  address: String,
  currentClass: String,
  section: String,
  currentSession: String,
  passportURL: { type: String, default: '/images/default-avatar.png' },
  isActive: { type: Boolean, default: true },
  lastLogin: Date,
  admissionDate: { type: Date, default: Date.now },
  archivedSessions: [archivedSessionSchema],
  campus: { type: String, default: 'Lagos' }
}, { timestamps: true });

studentSchema.index({ studentID: 1, campus: 1 }, { unique: true, sparse: true });

studentSchema.pre('save', async function (next) {
  if (!this.studentID || !String(this.studentID).trim()) {
    const base = (this._id ? this._id.toString() : Date.now().toString()).slice(-6).toUpperCase();
    const Student = mongoose.models.Student || this.constructor;
    let candidate = `STU${base}`;
    let counter = 1;

    while (await Student.exists({ studentID: candidate, campus: this.campus || 'Lagos' })) {
      candidate = `STU${base}${counter}`;
      counter += 1;
    }

    this.studentID = candidate;
  }

  if (this.isModified('parentPhone')) {
    this.parentPhone = normalizeContactValue(this.parentPhone);
  }
  if (this.isModified('parentEmail')) {
    this.parentEmail = normalizeContactValue(this.parentEmail);
  }

  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

studentSchema.pre('findOneAndUpdate', async function (next) {
  const update = this.getUpdate();
  if (update && typeof update === 'object') {
    if (Object.prototype.hasOwnProperty.call(update, 'parentPhone')) {
      update.parentPhone = normalizeContactValue(update.parentPhone);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'parentEmail')) {
      update.parentEmail = normalizeContactValue(update.parentEmail);
    }
    if (update.$set) {
      if (Object.prototype.hasOwnProperty.call(update.$set, 'parentPhone')) {
        update.$set.parentPhone = normalizeContactValue(update.$set.parentPhone);
      }
      if (Object.prototype.hasOwnProperty.call(update.$set, 'parentEmail')) {
        update.$set.parentEmail = normalizeContactValue(update.$set.parentEmail);
      }
    }
    try {
      await hashUpdatedPassword(update);
    } catch (error) {
      return next(error);
    }
  }
  next();
});

studentSchema.pre('updateOne', async function (next) {
  const update = this.getUpdate();
  if (update && typeof update === 'object') {
    if (Object.prototype.hasOwnProperty.call(update, 'parentPhone')) {
      update.parentPhone = normalizeContactValue(update.parentPhone);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'parentEmail')) {
      update.parentEmail = normalizeContactValue(update.parentEmail);
    }
    if (update.$set) {
      if (Object.prototype.hasOwnProperty.call(update.$set, 'parentPhone')) {
        update.$set.parentPhone = normalizeContactValue(update.$set.parentPhone);
      }
      if (Object.prototype.hasOwnProperty.call(update.$set, 'parentEmail')) {
        update.$set.parentEmail = normalizeContactValue(update.$set.parentEmail);
      }
    }
    try {
      await hashUpdatedPassword(update);
    } catch (error) {
      return next(error);
    }
  }
  next();
});

studentSchema.methods.comparePassword = async function (candidatePassword) {
  if (isBcryptHash(this.password)) {
    return bcrypt.compare(candidatePassword, this.password);
  }
  return typeof candidatePassword === 'string' && candidatePassword === this.password;
};

studentSchema.methods.passwordNeedsHash = function () {
  return !isBcryptHash(this.password);
};

studentSchema.statics.ensureMissingStudentIds = async function (campus = null) {
  const filter = {
    $or: [
      { studentID: '' },
      { studentID: null },
      { studentID: { $exists: false } }
    ]
  };

  if (campus) {
    filter.campus = campus;
  }

  const students = await this.find(filter).sort({ createdAt: 1 });
  let fixed = 0;

  for (const student of students) {
    const doc = await this.findById(student._id);
    if (!doc || (doc.studentID && String(doc.studentID).trim())) continue;

    doc.studentID = undefined;
    await doc.save();
    fixed += 1;
  }

  return fixed;
};

module.exports = mongoose.model('Student', studentSchema);
