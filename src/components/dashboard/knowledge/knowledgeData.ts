import type { KnowledgeFolder, KnowledgePage } from "./types";

export const INITIAL_KNOWLEDGE_FOLDERS: KnowledgeFolder[] = [
  {
    id: "getting-started",
    name: "Getting Started",
    description: "Starter templates and workspace notes.",
    parentId: null,
    updatedAt: "Today",
  },
];

export const INITIAL_KNOWLEDGE_PAGES: KnowledgePage[] = [
  {
    id: "page-welcome",
    title: "Welcome to KogSync",
    folderId: "getting-started",
    updatedAt: "Today",
    updatedOrder: 1,
    starred: true,
    excerpt:
      "Your workspace home for notes, docs, and team knowledge. Create folders or start from a template anytime.",
  },
  {
    id: "page-meeting-template",
    title: "Meeting Notes Template",
    folderId: "getting-started",
    updatedAt: "Today",
    updatedOrder: 2,
    starred: false,
    excerpt:
      "Structured template with attendees, agenda, key decisions, and follow-up action items.",
  },
  {
    id: "page-project-brief",
    title: "Project Brief Template",
    folderId: "getting-started",
    updatedAt: "Today",
    updatedOrder: 3,
    starred: false,
    excerpt:
      "Outline problem statement, goals, scope, and milestones before kicking off a new initiative.",
  },
];
