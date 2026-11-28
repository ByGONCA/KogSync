export interface KnowledgeFolder {
  id: string;
  name: string;
  description?: string;
  parentId: string | null;
  updatedAt: string;
}

export interface KnowledgePage {
  id: string;
  title: string;
  folderId: string;
  updatedAt: string;
  updatedOrder: number;
  starred: boolean;
  excerpt: string;
  content?: string;
}

export type KnowledgeLocation =
  | { kind: "root" }
  | { kind: "folder"; folderId: string }
  | { kind: "page"; pageId: string };
