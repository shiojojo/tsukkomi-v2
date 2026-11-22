// Re-export all database functions from domain-specific modules
// This maintains backward compatibility while organizing code by domain

// Answers domain
export {
  getUserAnswerData,
  searchAnswers,
  voteAnswer,
} from './db/answers';

// Favorites domain
export {
  addFavorite,
  removeFavorite,
  toggleFavorite,
  getFavoritesForProfile,
} from './db/favorites';

// Comments domain
export {
  getCommentsByAnswer,
  getCommentsForAnswers,
  addComment,
} from './db/comments';

// Topics domain
export {
  getTopics,
  getTopicsPaged,
  getTopicsByIds,
  getLatestTopic,
} from './db/topics';

// Users domain
export {
  getUsers,
  addSubUser,
  removeSubUser,
} from './db/users';

// Votes domain
export {
  getProfileAnswerData,
  getVotesByForAnswers,
} from './db/votes';

// LINE sync is handled by oogiriLineBot directly through Supabase.
