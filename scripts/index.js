module.exports = {
  searchResume: require("./search_resume"),
  resumeDetail: require("./resume_detail"),
  listJobs: require("./list_jobs"),
  getJobDetail: require("./get_job_detail"),
  inboundList: require("./inbound_list"),
  openChatContext: require("./open_chat_context"),
  listConversations: require("./list_conversations"),
  listChatMessages: require("./list_chat_messages"),
  sendChatMessage: require("./send_chat_message"),
  changeInboundStatus: require("./change_inbound_status"),
  prepareSendIm: require("./prepare_send_im"),
  capabilities: {
    read: [
      "search_resume",
      "resume_detail",
      "list_jobs",
      "get_job_detail",
      "inbound_list",
      "open_chat_context",
      "list_conversations",
      "list_chat_messages",
      "prepare_send_im"
    ],
    write: [
      "send_chat_message",
      "change_inbound_status"
    ],
    notes: [
      "Most interfaces rely on real page context and current login state.",
      "Write operations default to preview mode and should be explicitly confirmed."
    ]
  }
};
