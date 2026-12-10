package com.thesis.elearning.common.outbox;

/** Consumer contract invoked by {@link OutboxRelayScheduler} for matching event types. */
public interface OutboxEventHandler {

    boolean supports(String eventType);

    void handle(OutboxEvent event);
}
