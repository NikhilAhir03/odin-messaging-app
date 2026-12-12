import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import * as messageController from '../controllers/messageController.js';
import * as peopleController from '../controllers/peopleController.js';
import { redirectIfLoggedIn, requireLogin } from '../controllers/helpers.js';

const indexRouter = Router();

indexRouter.get('/', redirectIfLoggedIn, (req, res) => {
  res.render('index', { title: 'Simple, friendly messaging' });
});

indexRouter.get('/sign-up', redirectIfLoggedIn, authController.signUpGet);
indexRouter.post('/sign-up', redirectIfLoggedIn, authController.signUpPost);
indexRouter.get('/log-in', redirectIfLoggedIn, authController.logInGet);
indexRouter.post('/log-in', redirectIfLoggedIn, authController.logInPost);
indexRouter.post('/log-out', authController.logOutPost);

indexRouter.get('/messages', requireLogin, messageController.showInbox);
indexRouter.get('/messages/:username', requireLogin, messageController.showThread);
indexRouter.post('/messages/:username', requireLogin, messageController.sendMessage);
indexRouter.get('/messages/:username/new', requireLogin, messageController.listNewMessages);

indexRouter.get('/people', requireLogin, peopleController.listPeople);
indexRouter.get('/people/:username', requireLogin, peopleController.showPerson);
indexRouter.get('/profile', requireLogin, peopleController.editProfileGet);
indexRouter.post('/profile', requireLogin, peopleController.editProfilePost);

export default indexRouter;
