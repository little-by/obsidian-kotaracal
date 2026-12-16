export interface Project {
  id: string;
  name: string;
  color?: string;
}

export interface ChecklistItem {
  id: string;
  title: string;
  status: number;
  sortOrder?: number;
  startDate?: string;
  isAllDay?: boolean;
  timeZone?: string;
  completedTime?: string;
}

export interface Task {
  id: string;
  projectId: string;
  parentId?: string;
  items?: ChecklistItem[];
  title: string;
  content: string;
  startDate: string;
  dueDate: string;
  isAllDay: boolean;
  timeZone: string;
  priority: number;
  tags: string[];
  repeatFlag: string;
  status: number;
}
