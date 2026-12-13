import { GraphQLError } from "graphql";
import User from "../models/User.js";
import { signToken } from "../services/auth.js";
//import { AuthenticationError } from "@apollo/server";

// One message for "no such email" and "wrong password", so login can't be used to probe which emails exist.
const BAD_LOGIN = "Incorrect email or password";

const isDuplicateKeyError = (err: unknown) =>
    typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;

const resolvers = {
    Query: {
        getMe: async (_parent: any, _args: any, context: any) => {
            if (context.user) {
                let user;
                try {
                    user = await User.findById(context.user._id).select("-__v -password").populate("savedBooks");
                } catch (error) {
                    console.error("getMe failed:", error instanceof Error ? error.message : error);
                    throw new Error("You need to be logged in!");
                }
                return user;
            }
            return null;
        }
    },

    // Todo: implement 'addUser' resolver to log 'args', destructure 'username', 'email', 'password', create User, generate JWT via 'signToken', and return { token, user }
    // Note logs incoming 'args', validates input by extracting 'username', 'email', 'password' from args, calls User.create({ username, email, password }), uses signToken(user.username, user.email, user._id), and returns the new 'token' and 'user'
    // (args are deliberately NOT logged: they contain the plaintext password)


    Mutation: {
        addUser: async (_parent: any, args: any, _context: any) => {
            // validate the input data
            const { username, email, password } = args;
            // Create a new User instance
            let user;
            try {
                user = await User.create({ username, email, password });
            } catch (err) {
                // Don't send raw Mongo duplicate-key errors (they name the database, index and value)
                if (isDuplicateKeyError(err)) {
                    throw new GraphQLError("That username or email is already in use", {
                        extensions: { code: "BAD_USER_INPUT" },
                    });
                }
                throw err;
            }
            // create a new token for the user
            const token = signToken(user.username, user.email, user._id);
            return { token, user };
        },

        // Todo: implement login resolver to find user by email, verify password, generate JWT, and return token & user
        // Note uses User.findOne({ email: args.email }) and throws if no user, calls user.isCorrectPassword(args.password) and throws on bad credentials, then uses signToken(user.username, user.email, user._id) to create the token

        login: async (_parent: any, args: any, _context: any) => {
            const user = await User.findOne({ email: args.email });
            if (!user) {
                throw new GraphQLError(BAD_LOGIN, { extensions: { code: "UNAUTHENTICATED" } });
            }

            const correctPw = await user.isCorrectPassword(args.password);

            if (!correctPw) {
                throw new GraphQLError(BAD_LOGIN, { extensions: { code: "UNAUTHENTICATED" } });
            }
            // The token goes to the browser: it must carry the email, never the password hash
            const token = signToken(user.username, user.email, user._id);
            return { token, user };
        },

        // Todo: implement 'saveBook' resolver to add bookData to 'savedBooks' and return updated user
        // Note checks for context.user and throws error if not authenticated.
        // $addToSet can't dedupe here (each saved book subdocument gets a fresh _id), so the
        // filter only matches when this bookId isn't saved yet.


        saveBook: async (_parent: any, args: any, context: any) => {
            if (context.user) {
                const updatedUser = await User.findOneAndUpdate(
                    { _id: context.user._id, "savedBooks.bookId": { $ne: args.bookData.bookId } },
                    { $push: { savedBooks: args.bookData } },
                    { new: true, runValidators: true }
                );
                // Already saved: return the user unchanged
                return updatedUser ?? User.findById(context.user._id);
            }
            throw new Error("You need to be logged in!");
        },

        // Todo: implement deleteBook resolver to remove book from savedBooks by bookId using $pull
        // Note checks for context.user, uses User.findOneAndUpdate({ _id: context.user._id }, { $pull: { savedBooks: { bookId } } }, { new: true }), returns updated user, and throws if not authenticated


        deleteBook: async (_parent: any, { bookId }: any, context: any) => {
            if (context.user) {
                const updatedUser = await User.findOneAndUpdate(
                    { _id: context.user._id },
                    { $pull: { savedBooks: { bookId } } },
                    { new: true }
                );
                return updatedUser;
            }
            throw new Error("You need to be logged in!");
        }
    }
};

export default resolvers;
