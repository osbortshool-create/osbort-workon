const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Student = require('../models/Student');
const School = require('../models/School');
const Announcement = require('../models/Announcement');

// Landing Page
router.get('/', async (req, res) => {
  try {
    const school = await School.findOne({ campus: 'Lagos' }) || await School.findOne({}) || null;
    const announcements = await Announcement.find({
      isActive: true,
      targetAudience: { $in: ['all'] }
    }).sort({ createdAt: -1 }).limit(3);

    res.render('pages/landing', {
      title: 'Welcome to EduControl NG',
      school: school,
      announcements
    });
  } catch (error) {
    console.error('Error loading landing page:', error);
    res.render('pages/landing', {
      title: 'Welcome to EduControl NG',
      school: null,
      announcements: []
    });
  }
});

// Login Page
router.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  renderLoginPage(res, 'student');
});

// Staff sign-in uses the same form design as student sign-in, but a separate URL.
router.get('/admin', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  renderLoginPage(res, 'admin');
});

router.post('/login', async (req, res) => {
  const password = req.body.studentPassword || req.body.password;
  const { campus } = req.body;

  const selectedCampus = ['Lagos', 'Ekiti'].includes(campus) ? campus : '';
  const loginIdentifier = String(req.body.loginIdentifier || req.body.email || '').trim();

  try {
    if (!selectedCampus) {
      return renderLoginPage(res, 'student', 'Select your campus to continue.', campus);
    }
    if (!loginIdentifier || !password) {
      return renderLoginPage(res, 'student', 'Enter your parent phone or student ID and password.', selectedCampus);
    }

    const escapedIdentifier = loginIdentifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedStudentID = loginIdentifier.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const phoneVariants = [loginIdentifier];
    const digitsOnly = loginIdentifier.replace(/\D/g, '');
    if (digitsOnly && digitsOnly !== loginIdentifier) phoneVariants.push(digitsOnly);
    if (digitsOnly.startsWith('234') && digitsOnly.length > 10) {
      phoneVariants.push('0' + digitsOnly.slice(3));
      phoneVariants.push(digitsOnly.slice(3));
    }
    if (digitsOnly.length === 10 && !digitsOnly.startsWith('0')) {
      phoneVariants.push('0' + digitsOnly);
    }
    if (digitsOnly.startsWith('0') && digitsOnly.length === 11) {
      phoneVariants.push('+234' + digitsOnly.slice(1));
      phoneVariants.push('234' + digitsOnly.slice(1));
    }
    const uniquePhoneVariants = [...new Set(phoneVariants)];

    const students = await Student.find({
      campus: selectedCampus,
      $or: [
        { parentPhone: { $in: uniquePhoneVariants } },
        { parentEmail: { $regex: new RegExp('^' + escapedIdentifier + '$', 'i') } },
        { studentID: { $regex: new RegExp(`^\\s*${escapedStudentID}\\s*$`, 'i') } }
      ]
    });

    if (!students || students.length === 0) {
      return renderLoginPage(res, 'student', 'Invalid parent phone, student ID, or password.', selectedCampus);
    }

    let student = null;
    for (const candidate of students) {
      if (await candidate.comparePassword(password)) {
        student = candidate;
        break;
      }
    }

    if (!student) {
      return renderLoginPage(res, 'student', 'Invalid parent phone, student ID, or password.', selectedCampus);
    }

    if (!student.isActive) {
      return renderLoginPage(res, 'student', 'Your account has been deactivated. Contact the school administration.', selectedCampus);
    }

    if (student.passwordNeedsHash()) {
      student.password = password;
    }
    student.lastLogin = new Date();
    await student.save();

    req.session.user = {
      id: student._id,
      name: student.fullName,
      studentID: student.studentID,
      role: 'student',
      currentClass: student.currentClass,
      currentSession: student.currentSession,
      lastLogin: student.lastLogin,
      campus: selectedCampus
    };

    const announcements = await Announcement.find({
      isActive: true,
      targetAudience: { $in: ['all', 'students'] },
      campus: selectedCampus
    }).sort({ createdAt: -1 }).limit(3);

    req.session.announcements = announcements;
    await saveSession(req);
    return res.redirect('/student/portal');
  } catch (error) {
    console.error('Student login error:', error);
    return renderLoginPage(res, 'student', 'An error occurred during login. Please try again.', selectedCampus);
  }
});

router.post('/admin', async (req, res) => {
  const email = String(req.body.email || '').trim();
  const { password, campus } = req.body;
  const selectedCampus = ['Lagos', 'Ekiti'].includes(campus) ? campus : 'Lagos';

  try {
    if (!email || !password) {
      return renderLoginPage(res, 'admin', 'Enter your email address and password.');
    }

    let user = await User.findOne({ email, campus: selectedCampus });
    if (!user) {
      user = await User.findOne({ email });
    }

    if (!user || !['admin', 'teacher', 'officer'].includes(String(user.role || '').toLowerCase().trim())) {
      return renderLoginPage(res, 'admin', 'Invalid email or password.');
    }

    if (!(await user.comparePassword(password))) {
      return renderLoginPage(res, 'admin', 'Invalid email or password.');
    }

    if (!user.isActive) {
      return renderLoginPage(res, 'admin', 'Your account has been deactivated. Contact the administrator.');
    }

    user.lastLogin = new Date();
    await user.save();

    req.session.user = {
      id: user._id,
      name: user.name,
      email: user.email,
      role: String(user.role || '').toLowerCase().trim(),
      assignedSubjects: user.assignedSubjects,
      assignedClasses: user.assignedClasses,
      lastLogin: user.lastLogin,
      campus: selectedCampus
    };

    await saveSession(req);
    return res.redirect('/dashboard');
  } catch (error) {
    console.error('Staff login error:', error);
    return renderLoginPage(res, 'admin', 'An error occurred during login. Please try again.');
  }
});

function renderLoginPage(res, loginMode, error = null, selectedCampus = '') {
  const isAdminLogin = loginMode === 'admin';
  return res.render('pages/login', {
    title: isAdminLogin ? 'Admin Login - EduControl NG' : 'Login - EduControl NG',
    loginMode,
    error,
    selectedCampus
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save(error => error ? reject(error) : resolve());
  });
}

// Logout
router.get('/logout', (req, res) => {
  const isStaff = req.session.user && req.session.user.role !== 'student';
  req.session.destroy((err) => {
    if (err) {
      console.error('Logout error:', err);
    }
    res.redirect(isStaff ? '/admin' : '/login');
  });
});

module.exports = router;
