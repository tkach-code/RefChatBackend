import Joi, { ObjectSchema } from 'joi';
import { REACTION_TYPES } from '@global/helpers/reaction-counts';

const addReactionSchema: ObjectSchema = Joi.object().keys({
  // Ignored: notifications go to the post's author. Accepted so existing clients still validate.
  userTo: Joi.string().optional().allow(null, ''),
  postId: Joi.string().required().messages({
    'any.required': 'postId is a required property'
  }),
  type: Joi.string()
    .valid(...REACTION_TYPES)
    .required()
    .messages({
      'any.required': 'Reaction type is a required property',
      'any.only': 'Reaction type is not valid'
    }),
  profilePicture: Joi.string().optional().allow(null, ''),
  previousReaction: Joi.string().optional().allow(null, ''),
  postReactions: Joi.object().optional().allow(null, '')
});

export { addReactionSchema };
