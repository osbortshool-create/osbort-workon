const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const ejs = require('ejs');
const express = require('express');
const session = require('express-session');
const Student = require('../models/Student');
const Result = require('../models/Result');
const Session = require('../models/Session');
const Announcement = require('../models/Announcement');
const studentRoutes = require('../routes/student');

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { agent: false }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject);
  });
}

test('student pages hide unpublished current scores and retain published history filters', async (t) => {
  const originalMethods = {
    findById: Student.findById,
    find: Result.find,
    distinct: Result.distinct,
    getActiveSession: Session.getActiveSession,
    announcementFind: Announcement.find
  };
  const student = {
    _id: 'student-id',
    studentID: 'STU-1',
    fullName: 'Test Student',
    currentClass: 'Primary 4',
    currentSession: '2025/2026',
    campus: 'Lagos'
  };
  const results = [
    { studentID: 'STU-1', term: 'First Term', session: '2026/2027', status: 'draft', published: false },
    { studentID: 'STU-1', term: 'First Term', session: '2026/2027', status: 'approved', published: false },
    {
      studentID: 'STU-1',
      studentRef: 'student-id',
      studentName: 'Test Student',
      className: 'Primary 4',
      subject: 'Mathematics',
      term: 'Third Term',
      session: '2025/2026',
      status: 'published',
      published: true,
      ca1: 35,
      exam: 50,
      total: 85,
      grade: 'A',
      remark: 'Excellent'
    }
  ];

  Student.findById = async () => student;
  Session.getActiveSession = async () => ({
    sessionName: '2026/2027',
    currentTerm: 'First Term'
  });
  Result.distinct = async (field, filter) => {
    assert.ok(filter.$and.some(condition => condition.$or?.some(item => item.status === 'published' || item.published === true)));
    return field === 'term' ? ['Third Term'] : ['2025/2026'];
  };
  Result.find = query => ({
    sort() {
      const conditions = query.$and || [];
      if (!conditions.length) return Promise.resolve([]);

      const publicationCondition = conditions.find(condition => (
        condition.$or?.some(item => item.status === 'published' || item.published === true)
      ));
      assert.ok(publicationCondition, 'student result queries must require published results');

      const term = conditions.find(condition => Object.prototype.hasOwnProperty.call(condition, 'term'))?.term;
      const sessionName = conditions.find(condition => Object.prototype.hasOwnProperty.call(condition, 'session'))?.session;
      return Promise.resolve(results.filter(result => (
        (result.status === 'published' || result.published === true) &&
        (!term || result.term === term) &&
        (!sessionName || result.session === sessionName)
      )));
    }
  });
  Announcement.find = () => ({
    sort() { return this; },
    limit() { return Promise.resolve([]); }
  });

  const app = express();
  app.use(session({ secret: 'student-results-test', resave: false, saveUninitialized: true }));
  app.use((req, res, next) => {
    req.session.user = { id: 'student-id', studentID: 'STU-1', role: 'student' };
    req.session.campus = 'Lagos';
    res.render = (view, locals) => res.json({
      view,
      currentResults: locals.currentResults,
      currentTerm: locals.currentTerm,
      currentSession: locals.currentSession,
      groupedResults: locals.groupedResults,
      selectedTerm: locals.selectedTerm,
      selectedSession: locals.selectedSession
    });
    next();
  });
  app.use('/student', studentRoutes);

  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => {
      server.close(resolve);
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
    Student.findById = originalMethods.findById;
    Result.find = originalMethods.find;
    Result.distinct = originalMethods.distinct;
    Session.getActiveSession = originalMethods.getActiveSession;
    Announcement.find = originalMethods.announcementFind;
  });
  await new Promise(resolve => server.once('listening', resolve));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const portal = await getJson(`${baseUrl}/student/portal`);
  assert.deepEqual(portal.currentResults, []);
  assert.equal(portal.currentTerm, 'First Term');
  assert.equal(portal.currentSession, '2026/2027');

  const defaultResults = await getJson(`${baseUrl}/student/results`);
  assert.deepEqual(defaultResults.groupedResults, {});
  assert.equal(defaultResults.selectedTerm, 'First Term');
  assert.equal(defaultResults.selectedSession, '2026/2027');

  const historicalResults = await getJson(
    `${baseUrl}/student/results?session=2025%2F2026&term=Third%20Term`
  );
  assert.equal(Object.keys(historicalResults.groupedResults).length, 1);
  assert.equal(
    historicalResults.groupedResults['2025/2026-Third Term'].results[0].status,
    'published'
  );
});

test('portal stats render as one complete grid only when published results exist', () => {
  const templatePath = require('node:path').join(__dirname, '../views/pages/student/portal.ejs');
  const template = fs.readFileSync(templatePath, 'utf8')
    .replace("<%- include('../../partials/header') %>", '')
    .replace("<%- include('../../partials/footer') %>", '');
  const locals = {
    student: {
      passportURL: '',
      fullName: 'Test Student',
      studentID: 'STU-1',
      currentClass: 'Primary 4',
      currentSession: '2025/2026'
    },
    currentSession: '2026/2027',
    currentTerm: 'First Term',
    currentResults: [],
    stats: { classPosition: null, averageScore: 0, gradeDistribution: {}, totalMarks: 0, totalSubjects: 0 },
    announcements: [],
    loginAnnouncements: []
  };

  const emptyHtml = ejs.render(template, locals);
  assert.equal((emptyHtml.match(/class="stat-card/g) || []).length, 0);

  const result = {
    subject: 'Mathematics',
    ca1: 35,
    exam: 50,
    total: 85,
    grade: 'A',
    remark: 'Excellent',
    subjectPosition: 1
  };
  const populatedHtml = ejs.render(template, { ...locals, currentResults: [result] });
  const statsGrid = populatedHtml.match(/<div class="portal-stats">([\s\S]*?)<div class="portal-content">/);

  assert.ok(statsGrid);
  assert.equal((statsGrid[1].match(/class="stat-card/g) || []).length, 4);
});
