const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const Class = require('../models/Class');
const Student = require('../models/Student');
const Session = require('../models/Session');
const adminRoutes = require('../routes/admin');

function getResponse(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    }).on('error', reject);
  });
}

test('student login document is campus-scoped and clearly labels the default password', async (t) => {
  const originals = {
    classFind: Class.find,
    classFindOne: Class.findOne,
    sessionFind: Session.find,
    sessionFindOne: Session.findOne,
    getActiveSession: Session.getActiveSession,
    studentFind: Student.find
  };
  let studentFilter;

  Class.find = (filter) => ({
    sort: async () => {
      assert.deepEqual(filter, { isActive: true, campus: 'Lagos' });
      return [{ className: 'Primary 4' }];
    }
  });
  Class.findOne = async (filter) => {
    assert.deepEqual(filter, { className: 'Primary <4>', isActive: true, campus: 'Lagos' });
    return { className: 'Primary <4>' };
  };
  Session.find = (filter) => ({
    sort: async () => {
      assert.deepEqual(filter, { campus: 'Lagos' });
      return [{ sessionName: '2026/2027' }];
    }
  });
  Session.findOne = async (filter) => {
    assert.deepEqual(filter, { sessionName: '2026/2027', campus: 'Lagos' });
    return { sessionName: '2026/2027' };
  };
  Session.getActiveSession = async () => ({
    sessionName: '2026/2027',
    currentTerm: 'Third Term'
  });
  Student.find = (filter) => {
    studentFilter = filter;
    return {
      select(fields) {
        assert.equal(fields, 'fullName studentID');
        return this;
      },
      sort(fields) {
        assert.deepEqual(fields, { fullName: 1 });
        return this;
      },
      lean: async () => [{ fullName: 'Ada Student', studentID: 'STU-1' }]
    };
  };

  const app = express();
  app.use((req, res, next) => {
    req.session = { user: { role: 'admin' }, campus: 'Lagos' };
    res.render = (view, locals) => res.json({
      view,
      selectedClass: locals.selectedClass,
      selectedSession: locals.selectedSession,
      selectedTerm: locals.selectedTerm
    });
    next();
  });
  app.use('/admin', adminRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    Class.find = originals.classFind;
    Class.findOne = originals.classFindOne;
    Session.find = originals.sessionFind;
    Session.findOne = originals.sessionFindOne;
    Session.getActiveSession = originals.getActiveSession;
    Student.find = originals.studentFind;
  });

  const address = server.address();
  const pageResponse = await getResponse(
    `http://127.0.0.1:${address.port}/admin/students/credentials`
  );
  assert.equal(pageResponse.status, 200);
  assert.deepEqual(JSON.parse(pageResponse.body), {
    view: 'pages/admin/student-credentials',
    selectedClass: '',
    selectedSession: '2026/2027',
    selectedTerm: 'Third Term'
  });
  assert.match(pageResponse.headers['cache-control'], /no-store/);

  const response = await getResponse(
    `http://127.0.0.1:${address.port}/admin/students/credentials/download?class=Primary%20%3C4%3E&session=2026%2F2027&term=First%20Term`
  );

  assert.equal(response.status, 200);
  assert.match(response.headers['content-type'], /application\/msword/);
  assert.match(response.headers['content-disposition'], /\.doc/);
  assert.match(response.headers['cache-control'], /no-store/);
  assert.match(response.body, /STU-1/);
  assert.match(response.body, /Ada Student/);
  assert.match(response.body, /Student Name/);
  assert.match(response.body, /student123/);
  assert.match(response.body, /Primary &lt;4&gt;/);
  assert.deepEqual(studentFilter, {
    campus: 'Lagos',
    isActive: true,
    currentClass: 'Primary <4>',
    currentSession: '2026/2027'
  });
});
