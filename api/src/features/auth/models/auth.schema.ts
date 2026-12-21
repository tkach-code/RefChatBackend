import { hash, compare } from 'bcryptjs';
import { IAuthDocument } from '@auth/interfaces/auth.interface';
import { model, Model, Schema } from 'mongoose';
import { config } from '@root/config';

const SALT_ROUND = 10;

const authSchema: Schema = new Schema(
  {
    // Unique indexes stop two signups for one username or email (both stored normalized: see
    // signupData). A duplicate fails the insert with MongoDB error 11000.
    username: { type: String, unique: true },
    uId: { type: String },
    email: { type: String, unique: true },
    password: { type: String },
    avatarColor: { type: String },
    createdAt: { type: Date, default: Date.now },
    passwordResetToken: { type: String, default: '' },
    passwordResetExpires: { type: Number }
  },
  {
    toJSON: {
      transform(_doc, ret) {
        delete ret.password;
        return ret;
      }
    }
  }
);

authSchema.pre('save', async function (this: IAuthDocument) {
  const hashedPassword: string = await hash(this.password as string, SALT_ROUND);
  this.password = hashedPassword;
});

authSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  const hashedPassword: string = (this as unknown as IAuthDocument).password!;
  return compare(password, hashedPassword);
};

authSchema.methods.hashPassword = async function (password: string): Promise<string> {
  return hash(password, SALT_ROUND);
};

const AuthModel: Model<IAuthDocument> = model<IAuthDocument>('Auth', authSchema, 'Auth');

// Mongoose builds the indexes in the background and only reports a failure (for example duplicate
// usernames already in the collection) through this event; the app keeps running without them.
AuthModel.on('index', (error?: Error) => {
  if (error) {
    config.createLogger('authModel').error(error, 'Could not build the Auth unique indexes');
  }
});
export { AuthModel };
