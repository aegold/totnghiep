package com.thesis.elearning.config.cache;

/** Central registry of Spring Cache names used across modules. */
public final class CacheNames {

    public static final String EXAM_PAPER = "examPaper";
    public static final String COURSE_OUTLINE = "courseOutline";
    public static final String KNOWLEDGE_GRAPH = "knowledgeGraph";
    public static final String COURSE_ANALYTICS = "courseAnalytics";
    public static final String EXAM_ANALYTICS = "examAnalytics";

    private CacheNames() {}
}
