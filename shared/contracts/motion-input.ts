type MotionInput = Motion extends infer M ? M extends { id: string } ? Omit<M, 'id'> : never : never;
