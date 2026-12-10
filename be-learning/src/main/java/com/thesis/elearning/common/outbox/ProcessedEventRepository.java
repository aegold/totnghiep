package com.thesis.elearning.common.outbox;

import com.thesis.elearning.common.outbox.ProcessedEvent.ProcessedEventId;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProcessedEventRepository extends JpaRepository<ProcessedEvent, ProcessedEventId> {}
