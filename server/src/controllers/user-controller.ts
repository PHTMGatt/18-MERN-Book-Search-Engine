import type { Request, Response } from 'express';
// import user model
import User from '../models/User.js';
// import sign token function from auth
import { passwordMatches, signToken } from '../services/auth.js';
import { BookInputError, saveUserBook } from '../services/savedBooks.js';

// get a single user by either their id or their username
export const getSingleUser = async (req: Request, res: Response) => {
  const foundUser = await User.findOne({
    $or: [{ _id: req.user ? String(req.user._id) : req.params.id }, { username: req.params.username }],
  });

  if (!foundUser) {
    return res.status(400).json({ message: 'Cannot find a user with this id!' });
  }

  return res.json(foundUser);
};

// create a user, sign a token, and send it back (to client/src/components/SignUpForm.js)
export const createUser = async (req: Request, res: Response) => {
  const user = await User.create(req.body);

  if (!user) {
    return res.status(400).json({ message: 'Something is wrong!' });
  }
  const token = signToken(user.username, user.email, user._id);
  return res.json({ token, user });
};

// login a user, sign a token, and send it back (to client/src/components/LoginForm.js)
// {body} is destructured req.body
export const login = async (req: Request, res: Response) => {
  const user = await User.findOne({ $or: [{ username: req.body.username }, { email: req.body.email }] });
  if (!await passwordMatches(user, req.body.password) || !user) {
    return res.status(400).json({ message: 'Incorrect email or password' });
  }
  const token = signToken(user.username, user.email, user._id);
  return res.json({ token, user });
};

export const saveBook = async (req: Request, res: Response) => {
  try {
    const updatedUser = await saveUserBook(String(req.user._id), req.body);
    return res.json(updatedUser);
  } catch (error) {
    if (error instanceof BookInputError) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'Something went wrong.' });
  }
};

// remove a book from `savedBooks`
export const deleteBook = async (req: Request, res: Response) => {
  const updatedUser = await User.findOneAndUpdate(
    { _id: String(req.user._id) },
    { $pull: { savedBooks: { bookId: req.params.bookId } } },
    { new: true }
  );
  if (!updatedUser) {
    return res.status(404).json({ message: "Couldn't find user with this id!" });
  }
  return res.json(updatedUser);
};
