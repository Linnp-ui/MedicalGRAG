import React, { useState } from 'react';
import { X, ThumbsUp, ThumbsDown, Send } from 'lucide-react';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';

interface FeedbackModalProps {
  question: string;
  answer: string;
  rating: 1 | -1;
  onClose: () => void;
}

export function FeedbackModal({ question, answer, rating, onClose }: FeedbackModalProps) {
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    try {
      await api.submitFeedback({
        question,
        answer,
        rating: rating === 1 ? 5 : 1, // Map thumbs to 1-5 scale
        corrected_answer: comment || undefined,
        metadata: { ui_source: 'message_feedback' },
      });
      setSubmitted(true);
      setTimeout(onClose, 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to submit feedback');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {rating === 1 ? (
              <ThumbsUp className="w-5 h-5 text-emerald-600" />
            ) : (
              <ThumbsDown className="w-5 h-5 text-rose-600" />
            )}
            <h3 className="font-semibold text-slate-800">
              {rating === 1 ? '感谢反馈' : '哪里可以改进？'}
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        {submitted ? (
          <div className="text-center py-8">
            <div className="text-emerald-600 text-4xl mb-2">✓</div>
            <p className="text-slate-600">感谢您的反馈！</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-slate-500 mb-3">
              {rating === 1
                ? '可选：补充说明为什么这个回答有帮助'
                : '请描述问题所在或提供正确答案'}
            </p>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none resize-none text-sm"
              placeholder={rating === 1 ? '可选...' : '例如：答案不准确，应该是...'}
            />
            {error && (
              <div className="text-sm text-rose-600 mt-2">{error}</div>
            )}
            <div className="flex gap-3 mt-4">
              <button
                onClick={onClose}
                className="flex-1 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 text-sm"
              >
                跳过
              </button>
              <button
                onClick={handleSubmit}
                className="flex-1 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-sm flex items-center justify-center gap-1"
              >
                <Send className="w-4 h-4" />
                提交
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
